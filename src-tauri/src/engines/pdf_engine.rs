//! Ring 3: Non-destructive PDFium renderer and native vector PDF exporter.
//! May import `core::*`. MUST NOT import from `ai_sandbox`.
//!
//! Notes:
//! - Base PDF pages are referenced by asset hash, not re-embedded, so the
//!   exporter emits only the Luminar annotation layers (ink and frames) on
//!   blank pages that keep each original MediaBox.
//! - Ink point coordinates are treated as page-relative points with the origin
//!   at the top-left corner. They are flipped to PDF's bottom-left origin here.
//! - Layer opacity is not exported. Object-level opacity needs ExtGState
//!   resources and is a future addition.

use std::fs;
use std::path::Path;

use image::codecs::png::PngEncoder;
use image::{ExtendedColorType, ImageEncoder, RgbaImage};
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Document as LoDocument, Object, Stream};
use pdfium_render::prelude::{PdfRenderConfig, Pdfium};
use uuid::Uuid;

use crate::core::document::{
    AssetMeta, DocumentState, InkPoint, LayerNode, Orientation, PageNode, SceneObject, UUID,
};
use crate::core::storage::AssetStore;

/// Alias matching the name expected by `ipc::commands`.
pub type PdfRenderEngine = PdfEngine;

#[derive(Debug, Default)]
pub struct PdfEngine;

impl PdfEngine {
    pub fn new() -> Self {
        Self
    }

    // ------------------------------------------------------------------------
    // Import
    // ------------------------------------------------------------------------

    /// Ingests a PDF as an immutable asset and appends (or inserts) one
    /// `PageNode` per PDF page, each with a protected base layer and an
    /// editable annotation layer. Returns the IDs of the new pages.
    pub fn import_pdf(
        &self,
        pdf_path: &Path,
        doc: &mut DocumentState,
        assets: &mut AssetStore,
        insert_at_page: Option<usize>,
    ) -> Result<Vec<UUID>, String> {
        let bytes = fs::read(pdf_path).map_err(|e| format!("failed to read PDF: {e}"))?;
        let file_name = pdf_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "document.pdf".to_string());

        let hash: String = assets
            .ingest_bytes(&bytes, &file_name, "application/pdf")
            .map_err(|e| e.to_string())?;

        doc.manifest
            .asset_hashes
            .entry(hash.clone())
            .or_insert_with(|| AssetMeta {
                hash: hash.clone(),
                original_name: file_name.clone(),
                mime_type: "application/pdf".to_string(),
                byte_length: bytes.len() as u64,
            });

        let pdfium = bind_pdfium()?;
        let pdf = pdfium
            .load_pdf_from_byte_slice(&bytes, None)
            .map_err(|e| format!("failed to parse PDF: {e}"))?;

        let page_count = pdf.pages().len();
        let mut new_page_ids: Vec<UUID> = Vec::with_capacity(page_count as usize);

        for idx in 0..page_count {
            let page = pdf
                .pages()
                .get(idx)
                .map_err(|e| format!("failed to access PDF page {idx}: {e}"))?;
            let width_pt = page.width().value as f64;
            let height_pt = page.height().value as f64;

            let page_id = new_id();
            let base_layer_id = new_id();
            let annot_layer_id = new_id();

            let base_layer = LayerNode {
                id: base_layer_id.clone(),
                page_id: page_id.clone(),
                name: "PDF Base".to_string(),
                z_index: 0,
                visible: true,
                locked: true,
                opacity: 1.0,
                is_protected_base: true,
                object_order: Vec::new(),
            };
            let annot_layer = LayerNode {
                id: annot_layer_id.clone(),
                page_id: page_id.clone(),
                name: "Annotations".to_string(),
                z_index: 1,
                visible: true,
                locked: false,
                opacity: 1.0,
                is_protected_base: false,
                object_order: Vec::new(),
            };
            let page_node = PageNode {
                id: page_id.clone(),
                index: 0, // re-indexed below
                width_pt,
                height_pt,
                orientation: Orientation::for_dimensions(width_pt, height_pt),
                background_color: "#FFFFFF".to_string(),
                base_pdf_asset_hash: Some(hash.clone()),
                base_pdf_page_index: Some(idx as u32),
                layer_order: vec![base_layer_id, annot_layer_id],
            };

            doc.manifest.layers.insert(base_layer.id.clone(), base_layer);
            doc.manifest.layers.insert(annot_layer.id.clone(), annot_layer);
            doc.manifest.pages.insert(page_id.clone(), page_node);
            new_page_ids.push(page_id);
        }

        let len = doc.manifest.page_order.len();
        let insert_idx = insert_at_page.unwrap_or(len).min(len);
        for (offset, page_id) in new_page_ids.iter().enumerate() {
            doc.manifest.page_order.insert(insert_idx + offset, page_id.clone());
        }

        for (index, page_id) in doc.manifest.page_order.iter().enumerate() {
            if let Some(page) = doc.manifest.pages.get_mut(page_id) {
                page.index = index as u32;
            }
        }

        doc.dirty = true;
        doc.manifest.updated_at = chrono::Utc::now().to_rfc3339();
        Ok(new_page_ids)
    }

    // ------------------------------------------------------------------------
    // Rendering
    // ------------------------------------------------------------------------

    /// Renders one PDF page to PNG bytes. `scale` is clamped to `0.25..=4.0`.
    pub fn render_page_png(
        &self,
        pdf_bytes: &[u8],
        page_index: u16,
        scale: f32,
    ) -> Result<Vec<u8>, String> {
        let scale = scale.clamp(0.25, 4.0);
        let pdfium = bind_pdfium()?;
        let pdf = pdfium
            .load_pdf_from_byte_slice(pdf_bytes, None)
            .map_err(|e| format!("failed to parse PDF: {e}"))?;
        let page = pdf
            .pages()
            .get(page_index)
            .map_err(|e| format!("failed to access PDF page {page_index}: {e}"))?;

        let config = PdfRenderConfig::new().scale_page_by_factor(scale);
        let bitmap = page
            .render_with_config(&config)
            .map_err(|e| format!("render failed: {e}"))?;

        let width = bitmap.width() as u32;
        let height = bitmap.height() as u32;
        let rgba = bitmap.as_rgba_bytes();

        let image = RgbaImage::from_raw(width, height, rgba)
            .ok_or_else(|| "rendered bitmap has an unexpected buffer size".to_string())?;

        let mut png = Vec::new();
        PngEncoder::new(&mut png)
            .write_image(image.as_raw(), width, height, ExtendedColorType::Rgba8)
            .map_err(|e| format!("PNG encoding failed: {e}"))?;
        Ok(png)
    }

    // ------------------------------------------------------------------------
    // Vector export
    // ------------------------------------------------------------------------

    /// Exports the annotation layers of every page as a native vector PDF.
    /// Each output page keeps its original MediaBox. The file is written to a
    /// temporary sibling and renamed into place, so a crash cannot leave a
    /// partial PDF at `output_path`.
    pub fn export_vector_pdf(
        &self,
        output_path: &Path,
        doc: &DocumentState,
        _assets: &AssetStore,
    ) -> Result<(), String> {
        if doc.manifest.page_order.is_empty() {
            return Err("cannot export a document with no pages".to_string());
        }

        let mut lo = LoDocument::with_version("1.5");
        let pages_id = lo.new_object_id();
        let mut kids: Vec<Object> = Vec::with_capacity(doc.manifest.page_order.len());

        for page_id in &doc.manifest.page_order {
            let page = doc
                .manifest
                .pages
                .get(page_id)
                .ok_or_else(|| format!("page {page_id} not found"))?;

            let operations = build_page_operations(doc, page)?;
            let content = Content { operations }
                .encode()
                .map_err(|e| format!("content stream encoding failed: {e}"))?;
            let content_id = lo.add_object(Stream::new(dictionary! {}, content));

            let media_box = vec![
                Object::Integer(0),
                Object::Integer(0),
                Object::Real(page.width_pt as f32),
                Object::Real(page.height_pt as f32),
            ];

            let page_id_obj = lo.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => media_box,
                "Contents" => content_id,
                "Resources" => dictionary! {},
            });
            kids.push(Object::Reference(page_id_obj));
        }

        let count = kids.len() as i64;
        lo.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => count,
            }),
        );

        let catalog_id = lo.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        lo.trailer.set("Root", catalog_id);

        let mut buffer: Vec<u8> = Vec::new();
        lo.save_to(&mut buffer)
            .map_err(|e| format!("PDF serialization failed: {e}"))?;

        let tmp_path = output_path.with_extension("luminar.tmp");
        fs::write(&tmp_path, &buffer).map_err(|e| format!("failed to write temp PDF: {e}"))?;
        fs::rename(&tmp_path, output_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("failed to finalize PDF: {e}")
        })?;
        Ok(())
    }
}

// ============================================================================
// PDFIUM BINDING
// ============================================================================

/// Binds PDFium from the executable directory, then `./src-tauri/`, then the
/// system library path. Returns an actionable error if none succeed.
pub fn bind_pdfium() -> Result<Pdfium, String> {
    let candidate_paths = [
        Pdfium::pdfium_platform_library_name_at_path("./"),
        Pdfium::pdfium_platform_library_name_at_path("./src-tauri/"),
    ];

    for path in &candidate_paths {
        if let Ok(bindings) = Pdfium::bind_to_library(path) {
            return Ok(Pdfium::new(bindings));
        }
    }

    match Pdfium::bind_to_system_library() {
        Ok(bindings) => Ok(Pdfium::new(bindings)),
        Err(e) => Err(format!(
            "PDFium native library not found. Place 'pdfium.dll' (Windows) or \
             'libpdfium.so' (Linux) next to the executable, in 'src-tauri/', or in \
             a system library path. Underlying error: {e}"
        )),
    }
}

// ============================================================================
// VECTOR OPERATOR GENERATION
// ============================================================================

fn build_page_operations(doc: &DocumentState, page: &PageNode) -> Result<Vec<Operation>, String> {
    let page_h = page.height_pt as f32;
    let mut ops: Vec<Operation> = Vec::new();

    for layer_id in &page.layer_order {
        let layer = match doc.manifest.layers.get(layer_id) {
            Some(layer) if layer.visible => layer,
            _ => continue,
        };

        for object_id in &layer.object_order {
            let object = match doc.manifest.objects.get(object_id) {
                Some(obj) => obj,
                None => continue,
            };
            if !object.base().visible {
                continue;
            }

            match object {
                SceneObject::Ink { payload, .. } => {
                    if payload.points.len() < 2 {
                        continue;
                    }
                    let (r, g, b) = parse_hex_rgb(&payload.color);
                    ops.push(Operation::new("q", vec![]));
                    ops.push(Operation::new("RG", vec![r.into(), g.into(), b.into()]));
                    ops.push(Operation::new("w", vec![(payload.base_width_pt as f32).into()]));
                    ops.push(Operation::new("J", vec![Object::Integer(1)]));
                    ops.push(Operation::new("j", vec![Object::Integer(1)]));
                    append_smooth_stroke(&mut ops, &payload.points, page_h);
                    ops.push(Operation::new("S", vec![]));
                    ops.push(Operation::new("Q", vec![]));
                }
                SceneObject::Frame { base, payload } => {
                    let t = &base.transform;
                    let (r, g, b) = parse_hex_rgb(&payload.border_color);
                    let x = t.x as f32;
                    let w = t.width as f32;
                    let h = t.height as f32;
                    // Top-left origin rectangle converted to PDF bottom-left origin.
                    let y = page_h - (t.y as f32) - h;
                    ops.push(Operation::new("q", vec![]));
                    ops.push(Operation::new("RG", vec![r.into(), g.into(), b.into()]));
                    ops.push(Operation::new("w", vec![1.0_f32.into()]));
                    ops.push(Operation::new(
                        "re",
                        vec![x.into(), y.into(), w.into(), h.into()],
                    ));
                    ops.push(Operation::new("S", vec![]));
                    ops.push(Operation::new("Q", vec![]));
                }
                _ => {}
            }
        }
    }

    Ok(ops)
}

/// Emits a smooth cubic Bézier path (`m` then `c` segments) through the points
/// using Catmull-Rom to Bézier conversion. Endpoints are duplicated so the
/// curve starts and ends exactly on the first and last sample.
fn append_smooth_stroke(ops: &mut Vec<Operation>, points: &[InkPoint], page_h: f32) {
    let pts: Vec<(f32, f32)> = points
        .iter()
        .map(|p| (p.x as f32, page_h - p.y as f32))
        .collect();
    let n = pts.len();

    ops.push(Operation::new("m", vec![pts[0].0.into(), pts[0].1.into()]));

    for i in 0..n - 1 {
        let p0 = pts[i.saturating_sub(1)];
        let p1 = pts[i];
        let p2 = pts[i + 1];
        let p3 = pts[(i + 2).min(n - 1)];

        let c1 = (p1.0 + (p2.0 - p0.0) / 6.0, p1.1 + (p2.1 - p0.1) / 6.0);
        let c2 = (p2.0 - (p3.0 - p1.0) / 6.0, p2.1 - (p3.1 - p1.1) / 6.0);

        ops.push(Operation::new(
            "c",
            vec![
                c1.0.into(),
                c1.1.into(),
                c2.0.into(),
                c2.1.into(),
                p2.0.into(),
                p2.1.into(),
            ],
        ));
    }
}

/// Parses `#RRGGBB` (or `RRGGBB`) into normalized RGB. Falls back to black on
/// malformed input.
fn parse_hex_rgb(hex: &str) -> (f32, f32, f32) {
    let h = hex.trim_start_matches('#');
    if h.len() != 6 {
        return (0.0, 0.0, 0.0);
    }
    let parse = |range: std::ops::Range<usize>| -> Option<f32> {
        u8::from_str_radix(&h[range], 16).ok().map(|v| v as f32 / 255.0)
    };
    match (parse(0..2), parse(2..4), parse(4..6)) {
        (Some(r), Some(g), Some(b)) => (r, g, b),
        _ => (0.0, 0.0, 0.0),
    }
}

fn new_id() -> UUID {
    Uuid::now_v7().to_string()
}


