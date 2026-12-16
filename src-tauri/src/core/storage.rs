// src-tauri/src/core/storage.rs
// Ring 1: Atomic `.luminar` archive persistence & SHA-256 asset deduplication.
// MUST NOT import anything from `engines` or `ai_sandbox`.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::core::document::{AssetMeta, DocumentManifest, DocumentState};

const MANIFEST_ENTRY: &str = "manifest.json";
const ASSET_PREFIX: &str = "assets/";
const SUPPORTED_SCHEMA_VERSION: &str = "1.0.0";

/// Computes the lowercase hex SHA-256 digest of a byte slice.
fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest.iter() {
        out.push_str(&format!("{:02x}", b));
    }
    out
}

fn is_valid_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Content-addressed, deduplicating in-memory blob store keyed by SHA-256.
#[derive(Debug, Default, Clone)]
pub struct AssetStore {
    blobs: HashMap<String, Vec<u8>>,
}

impl AssetStore {
    pub fn new() -> Self {
        Self {
            blobs: HashMap::new(),
        }
    }

    /// Hashes `bytes`, stores them only if not already present, and returns metadata.
    pub fn ingest_bytes(&mut self, bytes: &[u8], original_name: &str, mime_type: &str) -> AssetMeta {
        let hash = sha256_hex(bytes);
        if !self.blobs.contains_key(&hash) {
            self.blobs.insert(hash.clone(), bytes.to_vec());
        }
        AssetMeta {
            hash,
            original_name: original_name.to_string(),
            mime_type: mime_type.to_string(),
            byte_length: bytes.len() as u64,
        }
    }

    pub fn get_bytes(&self, hash: &str) -> Option<&[u8]> {
        self.blobs.get(hash).map(|v| v.as_slice())
    }

    pub fn insert_raw(&mut self, hash: String, bytes: Vec<u8>) {
        self.blobs.insert(hash, bytes);
    }

    pub fn contains(&self, hash: &str) -> bool {
        self.blobs.contains_key(hash)
    }

    pub fn len(&self) -> usize {
        self.blobs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.blobs.is_empty()
    }
}

/// Atomically writes the document and its referenced assets to a `.luminar` ZIP archive.
pub fn save_archive(
    path: &Path,
    doc: &mut DocumentState,
    assets: &AssetStore,
) -> Result<(), String> {
    // Temp file must live on the same filesystem as the destination for an atomic rename.
    let parent: PathBuf = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p.to_path_buf(),
        _ => PathBuf::from("."),
    };
    std::fs::create_dir_all(&parent)
        .map_err(|e| format!("failed to create destination directory: {e}"))?;

    let temp_file = NamedTempFile::new_in(&parent)
        .map_err(|e| format!("failed to create temporary file: {e}"))?;

    {
        let mut zip = ZipWriter::new(temp_file.as_file());

        let manifest_opts = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .large_file(true);
        let asset_opts = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .large_file(true);

        let manifest_bytes = serde_json::to_vec(&doc.manifest)
            .map_err(|e| format!("failed to serialize manifest: {e}"))?;
        zip.start_file(MANIFEST_ENTRY, manifest_opts)
            .map_err(|e| format!("failed to start manifest entry: {e}"))?;
        zip.write_all(&manifest_bytes)
            .map_err(|e| format!("failed to write manifest: {e}"))?;

        // Deterministic ordering for reproducible archives.
        let mut hashes: Vec<&String> = doc.manifest.asset_hashes.keys().collect();
        hashes.sort();

        for hash in hashes {
            let bytes = assets
                .get_bytes(hash)
                .ok_or_else(|| format!("asset {hash} referenced by manifest is missing from store"))?;
            zip.start_file(format!("{ASSET_PREFIX}{hash}"), asset_opts)
                .map_err(|e| format!("failed to start asset entry {hash}: {e}"))?;
            zip.write_all(bytes)
                .map_err(|e| format!("failed to write asset {hash}: {e}"))?;
        }

        zip.finish()
            .map_err(|e| format!("failed to finalize archive: {e}"))?;
    }

    let mut file_ref = temp_file.as_file();
    file_ref
        .flush()
        .map_err(|e| format!("failed to flush archive: {e}"))?;
    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| format!("failed to sync archive to disk: {e}"))?;

    temp_file
        .persist(path)
        .map_err(|e| format!("failed to atomically persist archive: {}", e.error))?;

    doc.file_path = Some(path.to_path_buf());
    doc.dirty = false;
    Ok(())
}

/// Loads a `.luminar` archive, validating schema version and asset integrity.
pub fn load_archive(path: &Path) -> Result<(DocumentState, AssetStore), String> {
    let file = File::open(path).map_err(|e| format!("failed to open archive: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("invalid or corrupt archive: {e}"))?;

    // --- manifest.json ---
    let manifest: DocumentManifest = {
        let mut entry = archive
            .by_name(MANIFEST_ENTRY)
            .map_err(|e| format!("archive is missing manifest.json: {e}"))?;
        let mut buf = Vec::with_capacity(entry.size().min(64 * 1024 * 1024) as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("failed to read manifest.json: {e}"))?;
        serde_json::from_slice(&buf).map_err(|e| format!("failed to parse manifest.json: {e}"))?
    };

    if manifest.schema_version != SUPPORTED_SCHEMA_VERSION {
        return Err(format!(
            "unsupported schema version '{}' (expected '{}')",
            manifest.schema_version, SUPPORTED_SCHEMA_VERSION
        ));
    }

    // --- assets/<hash> ---
    let mut store = AssetStore::new();
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("failed to read archive entry {i}: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let Some(hash) = name.strip_prefix(ASSET_PREFIX) else {
            continue;
        };
        if !is_valid_hash(hash) {
            return Err(format!("invalid asset entry name '{name}'"));
        }

        let mut buf = Vec::with_capacity(entry.size().min(512 * 1024 * 1024) as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("failed to read asset {hash}: {e}"))?;

        let actual = sha256_hex(&buf);
        if actual != hash {
            return Err(format!(
                "integrity check failed for asset {hash}: computed digest {actual}"
            ));
        }
        store.insert_raw(hash.to_string(), buf);
    }

    for hash in manifest.asset_hashes.keys() {
        if !store.contains(hash) {
            return Err(format!("asset {hash} listed in manifest is missing from archive"));
        }
    }

    let doc = DocumentState {
        manifest,
        file_path: Some(path.to_path_buf()),
        dirty: false,
        revision: 1,
    };
    Ok((doc, store))
}

