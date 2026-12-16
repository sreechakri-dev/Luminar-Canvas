use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use crate::ai_sandbox::handwriting::HandwritingEngine;
use crate::ai_sandbox::shape_assist::{ShapeAssistEngine, ShapeSuggestion};
use crate::ai_sandbox::supervisor::{SupervisorState, WorkerSupervisor};
use crate::core::document::{DocumentManifest, InkPoint, SceneObject};
use crate::core::history::{CommandPatch, HistoryManager};
use crate::core::storage::StorageManager;
use crate::engines::latex_engine::{InlineLatexOptions, LatexEngine};
use crate::engines::notebook_engine::NotebookEngine;
use crate::engines::pdf_engine::{PdfExportOptions, PdfPageMeta, PdfRenderEngine};
use crate::engines::vector_engine::{VectorEngine, VectorTraceParams};

/// Shared application state managed by Tauri across all IPC threads.
pub struct AppState {
    pub document: Arc<RwLock<DocumentManifest>>,
    pub history: Arc<RwLock<HistoryManager>>,
    pub storage: Arc<StorageManager>,
    pub pdf_engine: Arc<PdfRenderEngine>,
    pub latex_engine: Arc<LatexEngine>,
    pub vector_engine: Arc<VectorEngine>,
    pub notebook_engine: Arc<NotebookEngine>,
    pub supervisor: Arc<WorkerSupervisor>,
    pub handwriting_engine: Arc<HandwritingEngine>,
    pub shape_assist: Arc<ShapeAssistEngine>,
}

/// Standardized serializable IPC error returned to the frontend without panicking.
#[derive(Debug, Serialize, Deserialize)]
pub struct IpcError {
    pub code: String,
    pub message: String,
    pub recoverable: bool,
}

impl<E: std::fmt::Display> From<E> for IpcError {
    fn from(err: E) -> Self {
        Self {
            code: "LUMINAR_IPC_ERR".to_string(),
            message: err.to_string(),
            recoverable: true,
        }
    }
}

pub type IpcResult<T> = Result<T, IpcError>;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchAck {
    pub revision: u64,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TileRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

// ============================================================================
// RING 1: IMMUTABLE DOCUMENT CORE, HISTORY & ATOMIC PERSISTENCE
// ============================================================================

#[tauri::command]
pub async fn doc_create(
    title: String,
    width_pt: f64,
    height_pt: f64,
    state: State<'_, AppState>,
) -> IpcResult<DocumentManifest> {
    let manifest = DocumentManifest::new(title, width_pt, height_pt);
    {
        let mut doc_guard = state.document.write().await;
        *doc_guard = manifest.clone();
    }
    {
        let mut hist_guard = state.history.write().await;
        hist_guard.reset_session(&manifest.id)?;
    }
    Ok(manifest)
}

#[tauri::command]
pub async fn doc_open(path: String, state: State<'_, AppState>) -> IpcResult<DocumentManifest> {
    let archive_path = PathBuf::from(path);
    let mut manifest = state.storage.open_archive(&archive_path).await?;

    // Automatically replay any unapplied WAL entries from crash recovery (FR-STO-005)
    let mut hist_guard = state.history.write().await;
    hist_guard.recover_wal(&mut manifest, &archive_path)?;

    let mut doc_guard = state.document.write().await;
    *doc_guard = manifest.clone();
    Ok(manifest)
}

#[tauri::command]
pub async fn doc_save(path: String, state: State<'_, AppState>) -> IpcResult<String> {
    let target_path = PathBuf::from(&path);
    let doc_snapshot = state.document.read().await.clone();

    state
        .storage
        .save_archive_atomic(&doc_snapshot, &target_path)
        .await?;

    let mut hist_guard = state.history.write().await;
    hist_guard.truncate_wal()?;
    Ok(path)
}

#[tauri::command]
pub async fn doc_apply_patch(
    patch: CommandPatch,
    state: State<'_, AppState>,
) -> IpcResult<PatchAck> {
    let mut doc_guard = state.document.write().await;
    let mut hist_guard = state.history.write().await;

    let revision = hist_guard.apply_and_journal(&mut doc_guard, patch)?;
    Ok(PatchAck {
        revision,
        can_undo: hist_guard.can_undo(),
        can_redo: hist_guard.can_redo(),
    })
}

#[tauri::command]
pub async fn doc_undo(state: State<'_, AppState>) -> IpcResult<DocumentManifest> {
    let mut doc_guard = state.document.write().await;
    let mut hist_guard = state.history.write().await;
    hist_guard.undo(&mut doc_guard)?;
    Ok(doc_guard.clone())
}

#[tauri::command]
pub async fn doc_redo(state: State<'_, AppState>) -> IpcResult<DocumentManifest> {
    let mut doc_guard = state.document.write().await;
    let mut hist_guard = state.history.write().await;
    hist_guard.redo(&mut doc_guard)?;
    Ok(doc_guard.clone())
}

// ============================================================================
// RING 3: SPECIALIZED CONTENT ENGINES (PDF, LATEX, VECTOR, NOTEBOOK)
// ============================================================================

#[tauri::command]
pub async fn doc_export_pdf(
    output_path: String,
    options: PdfExportOptions,
    state: State<'_, AppState>,
) -> IpcResult<String> {
    let doc_snapshot = state.document.read().await.clone();
    let out = PathBuf::from(&output_path);
    state
        .pdf_engine
        .export_vector_pdf(&doc_snapshot, &state.storage, &out, options)
        .await?;
    Ok(output_path)
}

#[tauri::command]
pub async fn pdf_import(
    path: String,
    insert_at_page: Option<usize>,
    state: State<'_, AppState>,
) -> IpcResult<(DocumentManifest, Vec<PdfPageMeta>)> {
    let source_path = PathBuf::from(path);
    let (asset_hash, pages_meta) = state
        .pdf_engine
        .ingest_immutable_pdf(&source_path, &state.storage)
        .await?;

    let mut doc_guard = state.document.write().await;
    doc_guard.insert_pdf_pages(&asset_hash, &pages_meta, insert_at_page)?;
    Ok((doc_guard.clone(), pages_meta))
}

#[tauri::command]
pub async fn pdf_render_tile(
    asset_hash: String,
    page_index: usize,
    zoom: f64,
    rect: TileRect,
    state: State<'_, AppState>,
) -> IpcResult<Vec<u8>> {
    let png_bytes = state
        .pdf_engine
        .render_tile_png(
            &asset_hash,
            page_index,
            zoom,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            &state.storage,
        )
        .await?;
    Ok(png_bytes)
}

#[tauri::command]
pub async fn latex_compile_inline(
    latex: String,
    options: InlineLatexOptions,
    state: State<'_, AppState>,
) -> IpcResult<String> {
    let svg = state
        .latex_engine
        .compile_inline_svg(&latex, &options)
        .await?;
    Ok(svg)
}

#[tauri::command]
pub async fn latex_compile_document(
    tex_source: String,
    state: State<'_, AppState>,
) -> IpcResult<Vec<String>> {
    let page_svgs = state
        .latex_engine
        .compile_full_document(&tex_source)
        .await?;
    Ok(page_svgs)
}

#[tauri::command]
pub async fn vector_trace_image(
    asset_hash: String,
    params: VectorTraceParams,
    state: State<'_, AppState>,
) -> IpcResult<String> {
    let clean_svg = state
        .vector_engine
        .trace_asset_to_svg(&asset_hash, &params, &state.storage)
        .await?;
    Ok(clean_svg)
}

#[tauri::command]
pub async fn notebook_import(
    path: String,
    page_id: String,
    layer_id: String,
    state: State<'_, AppState>,
) -> IpcResult<Vec<SceneObject>> {
    let nb_path = PathBuf::from(path);
    let objects = state
        .notebook_engine
        .parse_ipynb_to_objects(&nb_path, &page_id, &layer_id)
        .await?;
    Ok(objects)
}

// ============================================================================
// RING 4: SANDBOXED INTELLIGENCE & WATCHDOG-SUPERVISED WORKERS
// ============================================================================

#[tauri::command]
pub async fn ai_supervisor_status(state: State<'_, AppState>) -> IpcResult<SupervisorState> {
    Ok(state.supervisor.status().await)
}

#[tauri::command]
pub async fn ai_infer_shape(
    points: Vec<InkPoint>,
    state: State<'_, AppState>,
) -> IpcResult<Option<ShapeSuggestion>> {
    let engine = Arc::clone(&state.shape_assist);
    let result = state
        .supervisor
        .run_bounded("shape_assist", move || engine.recognize_stroke(&points))
        .await?;
    Ok(result)
}

#[tauri::command]
pub async fn ai_synthesize_handwriting(
    text: String,
    profile_id: String,
    state: State<'_, AppState>,
) -> IpcResult<Vec<InkPoint>> {
    let engine = Arc::clone(&state.handwriting_engine);
    let points = state
        .supervisor
        .run_bounded("handwriting_synth", move || {
            engine.synthesize_text(&text, &profile_id)
        })
        .await?;
    Ok(points)
}

