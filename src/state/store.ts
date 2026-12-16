import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";

// ============================================================================
// CANONICAL SCENE GRAPH & IPC TYPES (Synced 1:1 with SRS/ARCHITECTURE.md)
// ============================================================================

export type UUID = string;

export interface AssetMeta {
  hash: string;
  originalName: string;
  mimeType: string;
  byteLength: number;
}

export interface DocumentManifest {
  id: UUID;
  title: string;
  schemaVersion: "1.0.0";
  createdAt: string;
  updatedAt: string;
  pageOrder: UUID[];
  pages: Record<UUID, PageNode>;
  layers: Record<UUID, LayerNode>;
  objects: Record<UUID, SceneObject>;
  assetHashes: Record<string, AssetMeta>;
}

export interface PageNode {
  id: UUID;
  index: number;
  widthPt: number;
  heightPt: number;
  orientation: "portrait" | "landscape";
  backgroundColor: string;
  basePdfAssetHash?: string;
  basePdfPageIndex?: number;
  layerOrder: UUID[];
}

export interface LayerNode {
  id: UUID;
  pageId: UUID;
  name: string;
  zIndex: number;
  visible: boolean;
  locked: boolean;
  opacity: number;
  isProtectedBase: boolean;
  objectOrder: UUID[];
}

export interface Transform2D {
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg: number;
  scaleX: number;
  scaleY: number;
  aspectLocked: boolean;
}

export interface BaseSceneObject {
  id: UUID;
  pageId: UUID;
  layerId: UUID;
  transform: Transform2D;
  visible: boolean;
  locked: boolean;
  opacity: number;
  zIndex: number;
  errorState?: string;
}

export interface TextPayload {
  content: string;
  format: "plain" | "markdown" | "html";
  fontFamily: string;
  fontSizePt: number;
  color: string;
  backgroundColor: string;
  paddingPt: number;
}

export interface CodeOutputItem {
  outputType: "stream" | "display_data" | "execute_result" | "error";
  mimeType: "text/plain" | "text/html" | "image/png" | "image/svg+xml";
  data: string;
}

export interface CodePayload {
  source: string;
  language: string;
  origin: "ipynb" | "file" | "manual";
  showLineNumbers: boolean;
  executionCount?: number | null;
  outputs: CodeOutputItem[];
}

export interface LatexPayload {
  mode: "inline" | "document";
  rawLatex: string;
  compiledSvg: string;
  foregroundColor: string;
  backgroundColor: string;
  paddingPt: number;
  frameEnabled: boolean;
  frameColor: string;
  frameThicknessPt: number;
  frameCornerRadiusPt: number;
}

export interface ImagePayload {
  assetHash: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  cropRect?: { x: number; y: number; w: number; h: number };
  brightness: number;
  contrast: number;
  flipX: boolean;
  flipY: boolean;
}

export interface SvgPayload {
  rawSvg: string;
  sourceAssetHash?: string;
  fillOverride?: string;
  strokeOverride?: string;
}

export interface InkPoint {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  dtMs: number;
}

export interface InkPayload {
  brushPresetId: string;
  styleMode: "monoline" | "cursive" | "fountain" | "marker" | "pencil";
  color: string;
  baseWidthPt: number;
  realisticInk: boolean;
  points: InkPoint[];
  synthesizedFromProfile?: string;
}

export interface AnnotationNodePayload {
  title?: string;
  bodyMarkdown: string;
  badgeNumber?: number;
  backgroundColor: string;
  borderColor: string;
  anchoredToObjectId?: UUID;
}

export interface ConnectorPayload {
  sourceObjectId: UUID;
  targetObjectId: UUID;
  sourceAnchorUV: { u: number; v: number };
  targetAnchorUV: { u: number; v: number };
  routing: "straight" | "bezier" | "orthogonal";
  controlPoint1?: { x: number; y: number };
  controlPoint2?: { x: number; y: number };
  strokeColor: string;
  strokeWidthPt: number;
  dashed: boolean;
  startMarker: "none" | "arrow" | "dot" | "diamond";
  endMarker: "none" | "arrow" | "dot" | "diamond";
  label?: string;
}

export interface FramePayload {
  title: string;
  borderColor: string;
  backgroundColor: string;
  childObjectIds: UUID[];
}

export interface IntelligentObjectPayload {
  modelId: string;
  frozen: boolean;
  stateJson: string;
  visualSvg: string;
}

export type SceneObject = BaseSceneObject &
  (
    | { kind: "text"; payload: TextPayload }
    | { kind: "code"; payload: CodePayload }
    | { kind: "latex"; payload: LatexPayload }
    | { kind: "image"; payload: ImagePayload }
    | { kind: "svg"; payload: SvgPayload }
    | { kind: "ink"; payload: InkPayload }
    | { kind: "node"; payload: AnnotationNodePayload }
    | { kind: "connector"; payload: ConnectorPayload }
    | { kind: "frame"; payload: FramePayload }
    | { kind: "ai_obj"; payload: IntelligentObjectPayload }
  );

export type CommandPatch =
  | { type: "AddObject"; object: SceneObject }
  | { type: "UpdateObject"; objectId: UUID; before: SceneObject; after: SceneObject }
  | { type: "DeleteObject"; object: SceneObject }
  | { type: "AddLayer"; layer: LayerNode }
  | { type: "UpdateLayer"; layerId: UUID; before: LayerNode; after: LayerNode }
  | { type: "ReorderLayers"; pageId: UUID; beforeOrder: UUID[]; afterOrder: UUID[] };

export interface PatchAck {
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ViewportCamera {
  panX: number;
  panY: number;
  zoom: number; // 0.1 to 16.0 (10% - 1600%)
}

// ============================================================================
// ZUSTAND STORE & TYPED IPC ACTIONS
// ============================================================================

export interface LuminarStore {
  manifest: DocumentManifest | null;
  filePath: string | null;
  dirty: boolean;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;

  activePageId: UUID | null;
  activeLayerId: UUID | null;
  selectedObjectIds: UUID[];
  camera: ViewportCamera;

  zenMode: boolean;
  layerPanelOpen: boolean;
  latexModalOpen: boolean;
  editingLatexObjectId: UUID | null;
  toastMessage: string | null;

  // Document Lifecycle Actions
  createDocument: (title?: string, widthPt?: number, heightPt?: number) => Promise<void>;
  openDocument: (path: string) => Promise<void>;
  saveDocument: (path?: string) => Promise<void>;
  applyPatch: (patch: CommandPatch) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;

  // Selection, Layer & Camera Actions
  setActivePage: (pageId: UUID) => void;
  setActiveLayer: (layerId: UUID) => void;
  selectObjects: (ids: UUID[], append?: boolean) => void;
  clearSelection: () => void;
  setCamera: (partial: Partial<ViewportCamera>) => void;
  toggleZenMode: () => void;
  toggleLayerPanel: () => void;
  openLatexStudio: (objectId?: UUID | null) => void;
  closeLatexStudio: () => void;
  notify: (msg: string | null) => void;
}

export const useLuminarStore = create<LuminarStore>((set, get) => ({
  manifest: null,
  filePath: null,
  dirty: false,
  revision: 0,
  canUndo: false,
  canRedo: false,

  activePageId: null,
  activeLayerId: null,
  selectedObjectIds: [],
  camera: { panX: 48, panY: 32, zoom: 1.0 },

  zenMode: false,
  layerPanelOpen: true,
  latexModalOpen: false,
  editingLatexObjectId: null,
  toastMessage: null,

  createDocument: async (title = "Untitled Luminar", widthPt = 595.28, heightPt = 841.89) => {
    const manifest = await invoke<DocumentManifest>("doc_create", {
      title,
      widthPt,
      heightPt,
    });
    const firstPageId = manifest.pageOrder[0] ?? null;
    const firstPage = firstPageId ? manifest.pages[firstPageId] : null;
    const editableLayerId =
      firstPage?.layerOrder.find((lid) => !manifest.layers[lid]?.isProtectedBase) ??
      firstPage?.layerOrder[0] ??
      null;

    set({
      manifest,
      filePath: null,
      dirty: false,
      revision: 0,
      canUndo: false,
      canRedo: false,
      activePageId: firstPageId,
      activeLayerId: editableLayerId,
      selectedObjectIds: [],
    });
  },

  openDocument: async (path: string) => {
    const manifest = await invoke<DocumentManifest>("doc_open", { path });
    const firstPageId = manifest.pageOrder[0] ?? null;
    const firstPage = firstPageId ? manifest.pages[firstPageId] : null;
    const editableLayerId =
      firstPage?.layerOrder.find((lid) => !manifest.layers[lid]?.isProtectedBase) ??
      firstPage?.layerOrder[0] ??
      null;

    set({
      manifest,
      filePath: path,
      dirty: false,
      activePageId: firstPageId,
      activeLayerId: editableLayerId,
      selectedObjectIds: [],
    });
  },

  saveDocument: async (path?: string) => {
    const target = path ?? get().filePath;
    if (!target) return;
    await invoke<string>("doc_save", { path: target });
    set({ filePath: target, dirty: false });
  },

  applyPatch: async (patch: CommandPatch) => {
    const current = get().manifest;
    if (!current) return;

    // Optimistic local state update for <1ms UI responsiveness
    const nextManifest: DocumentManifest = structuredClone(current);
    switch (patch.type) {
      case "AddObject": {
        nextManifest.objects[patch.object.id] = patch.object;
        const layer = nextManifest.layers[patch.object.layerId];
        if (layer && !layer.objectOrder.includes(patch.object.id)) {
          layer.objectOrder.push(patch.object.id);
        }
        break;
      }
      case "UpdateObject": {
        nextManifest.objects[patch.objectId] = patch.after;
        break;
      }
      case "DeleteObject": {
        delete nextManifest.objects[patch.object.id];
        const layer = nextManifest.layers[patch.object.layerId];
        if (layer) {
          layer.objectOrder = layer.objectOrder.filter((id) => id !== patch.object.id);
        }
        break;
      }
      case "AddLayer": {
        nextManifest.layers[patch.layer.id] = patch.layer;
        const page = nextManifest.pages[patch.layer.pageId];
        if (page && !page.layerOrder.includes(patch.layer.id)) {
          page.layerOrder.push(patch.layer.id);
        }
        break;
      }
      case "UpdateLayer": {
        nextManifest.layers[patch.layerId] = patch.after;
        break;
      }
      case "ReorderLayers": {
        const page = nextManifest.pages[patch.pageId];
        if (page) page.layerOrder = [...patch.afterOrder];
        break;
      }
    }

    set({ manifest: nextManifest, dirty: true });

    const ack = await invoke<PatchAck>("doc_apply_patch", { patch });
    set({
      revision: ack.revision,
      canUndo: ack.canUndo,
      canRedo: ack.canRedo,
    });
  },

  undo: async () => {
    const manifest = await invoke<DocumentManifest>("doc_undo");
    set({ manifest, dirty: true, selectedObjectIds: [] });
  },

  redo: async () => {
    const manifest = await invoke<DocumentManifest>("doc_redo");
    set({ manifest, dirty: true, selectedObjectIds: [] });
  },

  setActivePage: (pageId) => set({ activePageId: pageId, selectedObjectIds: [] }),
  setActiveLayer: (layerId) => set({ activeLayerId: layerId }),

  selectObjects: (ids, append = false) =>
    set((state) => ({
      selectedObjectIds: append
        ? Array.from(new Set([...state.selectedObjectIds, ...ids]))
        : ids,
    })),

  clearSelection: () => set({ selectedObjectIds: [] }),

  setCamera: (partial) =>
    set((state) => ({
      camera: {
        ...state.camera,
        ...partial,
        zoom: Math.min(16.0, Math.max(0.1, partial.zoom ?? state.camera.zoom)),
      },
    })),

  toggleZenMode: () => set((state) => ({ zenMode: !state.zenMode })),
  toggleLayerPanel: () => set((state) => ({ layerPanelOpen: !state.layerPanelOpen })),
  openLatexStudio: (objectId = null) =>
    set({ latexModalOpen: true, editingLatexObjectId: objectId }),
  closeLatexStudio: () => set({ latexModalOpen: false, editingLatexObjectId: null }),
  notify: (msg) => set({ toastMessage: msg }),
}));

