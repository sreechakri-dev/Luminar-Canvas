// src-tauri/src/core/history.rs
//
// Ring 1: Command undo/redo and WAL crash recovery.
// Imports only from `core::*`; never from `engines` or `ai_sandbox`.
//
// Compatibility notes for the existing `ipc/commands.rs`:
// - It calls `apply_and_journal`, `reset_session`, `can_undo` and `can_redo`, so they are provided below.
// - It passes a `DocumentManifest` where this spec uses `DocumentState`; align the two when `document.rs` is written.
// - It expects `recover_wal(&mut manifest, &path)`. Use `has_pending_wal` and `recover_pending_wal` here instead.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::core::document::{DocumentState, LayerNode, SceneObject};

const DEFAULT_MAX_DEPTH: usize = 256;
const FRAME_HEADER_LEN: usize = 8;
/// Upper bound on a single WAL frame payload, so a corrupt length field cannot trigger a huge allocation.
const MAX_FRAME_PAYLOAD: usize = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum CommandPatch {
    AddObject {
        object: SceneObject,
    },
    UpdateObject {
        #[serde(rename = "objectId")]
        object_id: String,
        before: SceneObject,
        after: SceneObject,
    },
    DeleteObject {
        object: SceneObject,
    },
    AddLayer {
        layer: LayerNode,
    },
    UpdateLayer {
        #[serde(rename = "layerId")]
        layer_id: String,
        before: LayerNode,
        after: LayerNode,
    },
    ReorderLayers {
        #[serde(rename = "pageId")]
        page_id: String,
        #[serde(rename = "beforeOrder")]
        before_order: Vec<String>,
        #[serde(rename = "afterOrder")]
        after_order: Vec<String>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PatchAck {
    pub revision: u64,
    pub can_undo: bool,
    pub can_redo: bool,
}

pub struct HistoryManager {
    undo_stack: Vec<CommandPatch>,
    redo_stack: Vec<CommandPatch>,
    max_depth: usize,
    wal_path: PathBuf,
    wal_file: Option<File>,
    revision: u64,
}

impl HistoryManager {
    pub fn new(wal_path: PathBuf) -> Self {
        let wal_file = Self::open_append(&wal_path).ok();
        Self {
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            max_depth: DEFAULT_MAX_DEPTH,
            wal_path,
            wal_file,
            revision: 0,
        }
    }

    fn open_append(path: &Path) -> std::io::Result<File> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        OpenOptions::new().create(true).append(true).open(path)
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn set_max_depth(&mut self, depth: usize) {
        self.max_depth = depth.max(1);
        self.enforce_depth();
    }

    fn enforce_depth(&mut self) {
        if self.undo_stack.len() > self.max_depth {
            let excess = self.undo_stack.len() - self.max_depth;
            self.undo_stack.drain(0..excess);
        }
    }

    fn ack(&self) -> PatchAck {
        PatchAck {
            revision: self.revision,
            can_undo: self.can_undo(),
            can_redo: self.can_redo(),
        }
    }

    /// Appends `[u32 LE payload len][u32 LE CRC32][JSON bytes]` and flushes.
    fn append_wal(&mut self, patch: &CommandPatch) -> Result<(), String> {
        let payload = serde_json::to_vec(patch).map_err(|e| format!("WAL serialize failed: {e}"))?;
        if payload.len() > MAX_FRAME_PAYLOAD {
            return Err("WAL frame exceeds maximum payload size".to_string());
        }
        let crc = crc32fast::hash(&payload);

        let mut frame = Vec::with_capacity(FRAME_HEADER_LEN + payload.len());
        frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        frame.extend_from_slice(&crc.to_le_bytes());
        frame.extend_from_slice(&payload);

        if self.wal_file.is_none() {
            self.wal_file = Some(
                Self::open_append(&self.wal_path).map_err(|e| format!("WAL open failed: {e}"))?,
            );
        }
        let file = self.wal_file.as_mut().ok_or("WAL unavailable")?;
        file.write_all(&frame)
            .map_err(|e| format!("WAL write failed: {e}"))?;
        file.flush().map_err(|e| format!("WAL flush failed: {e}"))?;
        Ok(())
    }

    pub fn record_and_apply(
        &mut self,
        doc: &mut DocumentState,
        patch: CommandPatch,
    ) -> Result<PatchAck, String> {
        doc.apply_patch(&patch)?;
        self.append_wal(&patch)?;

        self.undo_stack.push(patch);
        self.enforce_depth();
        self.redo_stack.clear();
        self.revision += 1;
        Ok(self.ack())
    }

    /// Alias used by `ipc::commands::doc_apply_patch`; returns the new revision.
    pub fn apply_and_journal(
        &mut self,
        doc: &mut DocumentState,
        patch: CommandPatch,
    ) -> Result<u64, String> {
        self.record_and_apply(doc, patch).map(|ack| ack.revision)
    }

    pub fn undo(&mut self, doc: &mut DocumentState) -> Result<PatchAck, String> {
        let patch = self.undo_stack.pop().ok_or("Nothing to undo")?;
        let inverse = DocumentState::invert_patch(&patch);

        let result = doc.apply_patch(&inverse).and_then(|_| self.append_wal(&inverse));
        if let Err(e) = result {
            // Keep stacks consistent on failure.
            self.undo_stack.push(patch);
            return Err(e);
        }

        self.redo_stack.push(patch);
        self.revision += 1;
        Ok(self.ack())
    }

    pub fn redo(&mut self, doc: &mut DocumentState) -> Result<PatchAck, String> {
        let patch = self.redo_stack.pop().ok_or("Nothing to redo")?;

        let result = doc.apply_patch(&patch).and_then(|_| self.append_wal(&patch));
        if let Err(e) = result {
            self.redo_stack.push(patch);
            return Err(e);
        }

        self.undo_stack.push(patch);
        self.enforce_depth();
        self.revision += 1;
        Ok(self.ack())
    }

    /// Clears in-memory history and the WAL for a fresh document session.
    pub fn reset_session(&mut self, _document_id: &str) -> Result<(), String> {
        self.undo_stack.clear();
        self.redo_stack.clear();
        self.revision = 0;
        self.truncate_wal()
    }

    /// Truncates `wal.bin` to 0 bytes and syncs (call after a successful `.luminar` save).
    pub fn truncate_wal(&mut self) -> Result<(), String> {
        // Drop the append handle first (required on Windows before truncating).
        self.wal_file = None;

        {
            let file = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&self.wal_path)
                .map_err(|e| format!("WAL truncate failed: {e}"))?;
            file.sync_all()
                .map_err(|e| format!("WAL sync failed: {e}"))?;
        }

        self.wal_file = Some(
            Self::open_append(&self.wal_path).map_err(|e| format!("WAL reopen failed: {e}"))?,
        );
        Ok(())
    }

    pub fn has_pending_wal(wal_path: &Path) -> bool {
        std::fs::metadata(wal_path)
            .map(|m| m.is_file() && m.len() > 0)
            .unwrap_or(false)
    }

    /// Reads frames sequentially and verifies each CRC32. Stops cleanly at EOF,
    /// a torn trailing frame, a checksum mismatch, or an undecodable payload.
    pub fn recover_pending_wal(wal_path: &Path) -> Result<Vec<CommandPatch>, String> {
        let bytes = match std::fs::read(wal_path) {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("WAL read failed: {e}")),
        };

        let mut patches = Vec::new();
        let mut offset = 0usize;

        while offset + FRAME_HEADER_LEN <= bytes.len() {
            let len = u32::from_le_bytes([
                bytes[offset],
                bytes[offset + 1],
                bytes[offset + 2],
                bytes[offset + 3],
            ]) as usize;
            let expected_crc = u32::from_le_bytes([
                bytes[offset + 4],
                bytes[offset + 5],
                bytes[offset + 6],
                bytes[offset + 7],
            ]);

            if len > MAX_FRAME_PAYLOAD {
                break;
            }
            let start = offset + FRAME_HEADER_LEN;
            let end = match start.checked_add(len) {
                Some(end) if end <= bytes.len() => end,
                _ => break, // torn trailing frame
            };

            let payload = &bytes[start..end];
            if crc32fast::hash(payload) != expected_crc {
                break;
            }
            match serde_json::from_slice::<CommandPatch>(payload) {
                Ok(patch) => patches.push(patch),
                Err(_) => break,
            }
            offset = end;
        }

        Ok(patches)
    }
}

