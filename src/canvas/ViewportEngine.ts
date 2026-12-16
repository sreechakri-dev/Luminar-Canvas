// src/canvas/ViewportEngine.ts
//
// Ring 2: 3-layer canvas compositor (base / scene / overlay) with an R-Tree spatial index.
// Imports strictly from `../state/store`, plus rbush and the Tauri IPC bridge.
//
// DEVIATIONS AND ASSUMPTIONS (check these against your other files):
// 1. IPC: the spec says `invoke("pdf_render_page", ...)`, but the registered command in
//    `ipc/commands.rs` is `pdf_render_tile(assetHash, pageIndex, zoom, rect)`. This file calls that.
//    It assumes `zoom` is pixels-per-point and `rect` is in page points (top-left origin).
// 2. World space is page points with the active page's top-left at (0, 0).
//    Screen = world * zoom + pan, in CSS pixels relative to the container.
// 3. Ink points are absolute page coordinates; the ink object's `transform` is ignored when drawing.
// 4. Image assets have no bytes-reading IPC command, so `image` objects need
//    `setAssetUrlResolver(hash => url)` (for example via `convertFileSrc`). Otherwise a placeholder is drawn.
// 5. `ImagePayload.brightness` and `contrast` are multipliers where 1.0 is neutral.
//    `cropRect` is in source-image pixels.
// 6. Wheel input zooms by default. Pass `{ wheelMode: "pan" }` for trackpad-style scrolling;
//    Ctrl/Cmd+wheel (and pinch) always zoom.
// 7. Code cells are drawn as plain monospace text; Shiki highlighting belongs to `CodeCellWidget`.

import RBush from "rbush";
import { invoke } from "@tauri-apps/api/core";
import {
  useLuminarStore,
  type AnnotationNodePayload,
  type CodePayload,
  type ConnectorPayload,
  type DocumentManifest,
  type FramePayload,
  type ImagePayload,
  type InkPayload,
  type LatexPayload,
  type PageNode,
  type SceneObject,
  type TextPayload,
  type Transform2D,
  type ViewportCamera,
} from "../state/store";

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface SpatialItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  objectId: string;
}

export interface RenderLayers {
  base?: boolean;
  scene?: boolean;
  overlay?: boolean;
}

export interface OverlayView {
  camera: ViewportCamera;
  dpr: number;
  width: number;
  height: number;
  engine: ViewportEngine;
}

/** Called with a context already transformed into world space (1 unit = 1 pt). */
export type OverlayPainter = (ctx: CanvasRenderingContext2D, view: OverlayView) => void;

export interface ViewportEngineOptions {
  wheelMode?: "zoom" | "pan";
  assetUrlResolver?: (assetHash: string) => string | null;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Vec {
  x: number;
  y: number;
}

interface CachedImage {
  img: HTMLImageElement;
  ready: boolean;
  failed: boolean;
}

// ============================================================================
// CONSTANTS & PURE HELPERS
// ============================================================================

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 16.0;
const TILE_PX = 512;
const MAX_TILES = 96;
const MAX_INFLIGHT_TILES = 4;
const MAX_VISIBLE_TILES = 400;
const TILE_RETRY_MS = 5000;
const MAX_IMAGE_CACHE = 256;
const MAX_TEXT_CACHE = 512;
const SELECTION_COLOR = "#3b82f6";
const MONO_FONT = '12px ui-monospace, "JetBrains Mono", Consolas, monospace';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => (Number.isFinite(v) ? clamp(v, 0, 1) : 1);
const effScale = (v: number): number => (Number.isFinite(v) && v !== 0 ? Math.abs(v) : 1);

function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

function isTransparent(color: string | undefined | null): boolean {
  return !color || color === "transparent" || color === "none";
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function plainText(content: string, format: TextPayload["format"]): string {
  if (format === "markdown") {
    return content.replace(/^#{1,6}\s+/gm, "").replace(/(\*\*|__|`)/g, "");
  }
  if (format === "html") {
    return content
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }
  return content;
}

function prepareSvg(raw: string, css: string): string {
  let svg = raw.trim();
  if (!/<svg\b[^>]*\sxmlns\s*=/.test(svg)) {
    svg = svg.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (css) {
    svg = svg.replace(/<svg\b[^>]*>/, (m) => (m.endsWith("/>") ? m : `${m}<style>${css}</style>`));
  }
  return svg;
}

function pointSegmentDistance(p: Vec, a: Vec, b: Vec): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= Number.EPSILON) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

function anchorPoint(o: SceneObject, uv: { u: number; v: number }): Vec {
  const t = o.transform;
  const w = t.width * effScale(t.scaleX);
  const h = t.height * effScale(t.scaleY);
  const cx = t.x + t.width / 2;
  const cy = t.y + t.height / 2;
  const lx = (uv.u - 0.5) * w;
  const ly = (uv.v - 0.5) * h;
  const rad = (t.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos };
}

function anchorDirection(uv: { u: number; v: number }, from: Vec, to: Vec): Vec {
  if (uv.u <= 0.25) return { x: -1, y: 0 };
  if (uv.u >= 0.75) return { x: 1, y: 0 };
  if (uv.v <= 0.25) return { x: 0, y: -1 };
  if (uv.v >= 0.75) return { x: 0, y: 1 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** Resolves a connector to a world-space polyline (bezier routes are sampled). */
function connectorPolyline(c: ConnectorPayload, manifest: DocumentManifest): Vec[] | null {
  const src = manifest.objects[c.sourceObjectId];
  const dst = manifest.objects[c.targetObjectId];
  if (!src || !dst) return null;

  const p0 = anchorPoint(src, c.sourceAnchorUV);
  const p1 = anchorPoint(dst, c.targetAnchorUV);

  switch (c.routing) {
    case "straight":
      return [p0, p1];
    case "orthogonal": {
      const midX = (p0.x + p1.x) / 2;
      return [p0, { x: midX, y: p0.y }, { x: midX, y: p1.y }, p1];
    }
    case "bezier":
    default: {
      let c1: Vec;
      let c2: Vec;
      if (c.controlPoint1 && c.controlPoint2) {
        c1 = c.controlPoint1;
        c2 = c.controlPoint2;
      } else {
        const dist = clamp(Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.4, 30, 200);
        const d0 = anchorDirection(c.sourceAnchorUV, p0, p1);
        const d1 = anchorDirection(c.targetAnchorUV, p1, p0);
        c1 = { x: p0.x + d0.x * dist, y: p0.y + d0.y * dist };
        c2 = { x: p1.x + d1.x * dist, y: p1.y + d1.y * dist };
      }
      const out: Vec[] = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const a = mt * mt * mt;
        const b = 3 * mt * mt * t;
        const cc = 3 * mt * t * t;
        const d = t * t * t;
        out.push({
          x: a * p0.x + b * c1.x + cc * c2.x + d * p1.x,
          y: a * p0.y + b * c1.y + cc * c2.y + d * p1.y,
        });
      }
      return out;
    }
  }
}

function rotatedBox(t: Transform2D): Box {
  const w = t.width * effScale(t.scaleX);
  const h = t.height * effScale(t.scaleY);
  const cx = t.x + t.width / 2;
  const cy = t.y + t.height / 2;
  const rad = (t.rotationDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const ex = (w * cos + h * sin) / 2;
  const ey = (w * sin + h * cos) / 2;
  return { minX: cx - ex, minY: cy - ey, maxX: cx + ex, maxY: cy + ey };
}

function boxOfPoints(pts: Vec[], pad: number): Box | null {
  if (pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

// ============================================================================
// VIEWPORT ENGINE
// ============================================================================

export class ViewportEngine {
  public readonly container: HTMLElement;
  public readonly baseCanvas: HTMLCanvasElement;
  public readonly sceneCanvas: HTMLCanvasElement;
  public readonly overlayCanvas: HTMLCanvasElement;

  /** SelectionManager can set this to false to draw its own selection chrome. */
  public drawDefaultSelection = true;

  private readonly baseCtx: CanvasRenderingContext2D;
  private readonly sceneCtx: CanvasRenderingContext2D;
  private readonly overlayCtx: CanvasRenderingContext2D;

  private readonly tree = new RBush<SpatialItem>();
  private readonly painters = new Set<OverlayPainter>();

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  private wheelMode: "zoom" | "pan";
  private assetUrlResolver: ((hash: string) => string | null) | null;

  private rafId: number | null = null;
  private pending = { base: false, scene: false, overlay: false };
  private disposed = false;

  private resizeObserver: ResizeObserver | null = null;
  private dprQuery: MediaQueryList | null = null;
  private unsubscribeStore: (() => void) | null = null;

  private readonly tiles = new Map<string, ImageBitmap>();
  private readonly tilesPending = new Set<string>();
  private readonly tilesFailed = new Map<string, number>();
  private tilesInflight = 0;

  private readonly images = new Map<string, CachedImage>();
  private readonly textCache = new Map<string, string[]>();

  constructor(container: HTMLElement, options: ViewportEngineOptions = {}) {
    this.container = container;
    this.wheelMode = options.wheelMode ?? "zoom";
    this.assetUrlResolver = options.assetUrlResolver ?? null;

    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    container.style.overflow = "hidden";
    container.style.touchAction = "none";

    this.baseCanvas = this.makeCanvas();
    this.sceneCanvas = this.makeCanvas();
    this.overlayCanvas = this.makeCanvas();
    container.append(this.baseCanvas, this.sceneCanvas, this.overlayCanvas);

    const base = this.baseCanvas.getContext("2d", { alpha: true });
    const scene = this.sceneCanvas.getContext("2d", { alpha: true });
    const overlay = this.overlayCanvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!base || !scene || !overlay) {
      throw new Error("ViewportEngine: 2D canvas context is unavailable");
    }
    this.baseCtx = base;
    this.sceneCtx = scene;
    this.overlayCtx = overlay;

    container.addEventListener("wheel", this.onWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.watchDpr();
    this.resize();

    this.syncIndexFromStore();
    this.unsubscribeStore = useLuminarStore.subscribe((state, prev) => {
      if (state.manifest !== prev.manifest || state.activePageId !== prev.activePageId) {
        this.syncIndexFromStore();
        this.requestRender();
      } else if (state.camera !== prev.camera) {
        this.requestRender();
      } else if (state.selectedObjectIds !== prev.selectedObjectIds) {
        this.requestRender({ overlay: true });
      }
    });

    this.requestRender();
  }

  // --------------------------------------------------------------------------
  // Setup / lifecycle
  // --------------------------------------------------------------------------

  private makeCanvas(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    const s = c.style;
    s.position = "absolute";
    s.left = "0";
    s.top = "0";
    s.width = "100%";
    s.height = "100%";
    s.display = "block";
    s.pointerEvents = "none";
    return c;
  }

  private watchDpr(): void {
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.dprQuery.addEventListener("change", this.onDprChange);
  }

  private onDprChange = (): void => {
    this.resize();
    this.watchDpr();
  };

  private resize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    this.cssWidth = Math.max(1, Math.floor(rect.width));
    this.cssHeight = Math.max(1, Math.floor(rect.height));
    this.dpr = window.devicePixelRatio || 1;
    for (const c of [this.baseCanvas, this.sceneCanvas, this.overlayCanvas]) {
      c.width = Math.max(1, Math.round(this.cssWidth * this.dpr));
      c.height = Math.max(1, Math.round(this.cssHeight * this.dpr));
    }
    this.requestRender();
  }

  public get width(): number {
    return this.cssWidth;
  }

  public get height(): number {
    return this.cssHeight;
  }

  public getDevicePixelRatio(): number {
    return this.dpr;
  }

  public setWheelMode(mode: "zoom" | "pan"): void {
    this.wheelMode = mode;
  }

  public setAssetUrlResolver(fn: ((assetHash: string) => string | null) | null): void {
    this.assetUrlResolver = fn;
    this.requestRender({ scene: true });
  }

  /** Registers a world-space overlay painter (live ink, marquee, connectors, guides). */
  public addOverlayPainter(painter: OverlayPainter): () => void {
    this.painters.add(painter);
    this.requestRender({ overlay: true });
    return () => {
      this.painters.delete(painter);
      this.requestRender({ overlay: true });
    };
  }

  /** Drops cached PDF tiles (for example after the base PDF asset changes). */
  public invalidateTiles(): void {
    this.closeTiles();
    this.requestRender({ base: true });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    this.dprQuery = null;
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.container.removeEventListener("wheel", this.onWheel);

    this.closeTiles();
    this.tilesFailed.clear();
    this.images.clear();
    this.textCache.clear();
    this.painters.clear();
    this.tree.clear();

    this.baseCanvas.remove();
    this.sceneCanvas.remove();
    this.overlayCanvas.remove();
  }

  private closeTiles(): void {
    for (const bmp of this.tiles.values()) bmp.close();
    this.tiles.clear();
  }

  // --------------------------------------------------------------------------
  // Coordinates, zoom and pan
  // --------------------------------------------------------------------------

  private get camera(): ViewportCamera {
    return useLuminarStore.getState().camera;
  }

  /** Container-relative CSS pixels -> world points. */
  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const { panX, panY, zoom } = this.camera;
    return { x: (sx - panX) / zoom, y: (sy - panY) / zoom };
  }

  /** World points -> container-relative CSS pixels. */
  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const { panX, panY, zoom } = this.camera;
    return { x: wx * zoom + panX, y: wy * zoom + panY };
  }

  /** Viewport client coordinates (for example from a PointerEvent) -> world points. */
  public clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.container.getBoundingClientRect();
    return this.screenToWorld(clientX - rect.left, clientY - rect.top);
  }

  public panBy(dx: number, dy: number): void {
    if (!dx && !dy) return;
    const cam = this.camera;
    useLuminarStore.getState().setCamera({ panX: cam.panX + dx, panY: cam.panY + dy });
  }

  public handleWheel(e: WheelEvent): void {
    e.preventDefault();

    let dx = e.deltaX;
    let dy = e.deltaY;
    if (e.deltaMode === 1) {
      dx *= 16;
      dy *= 16;
    } else if (e.deltaMode === 2) {
      dx *= this.cssWidth;
      dy *= this.cssHeight;
    }

    const wantsZoom = e.ctrlKey || e.metaKey || this.wheelMode === "zoom";
    if (!wantsZoom) {
      this.panBy(-dx, -dy);
      return;
    }

    const rect = this.container.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const sensitivity = e.ctrlKey ? 0.01 : 0.0015;
    const factor = Math.exp(-clamp(dy, -240, 240) * sensitivity);

    const cam = this.camera;
    const nextZoom = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (nextZoom === cam.zoom) return;

    // Keep the world point under the cursor fixed on screen.
    const wx = (sx - cam.panX) / cam.zoom;
    const wy = (sy - cam.panY) / cam.zoom;
    useLuminarStore.getState().setCamera({
      zoom: nextZoom,
      panX: sx - wx * nextZoom,
      panY: sy - wy * nextZoom,
    });
  }

  private onWheel = (e: WheelEvent): void => this.handleWheel(e);

  // --------------------------------------------------------------------------
  // Spatial index
  // --------------------------------------------------------------------------

  private syncIndexFromStore(): void {
    const { manifest, activePageId } = useLuminarStore.getState();
    if (manifest && activePageId) {
      this.rebuildSpatialIndex(manifest, activePageId);
    } else {
      this.tree.clear();
    }
  }

  /** World-space bounds of an object, including stroke padding for ink and connectors. */
  public getObjectBounds(obj: SceneObject, manifest: DocumentManifest): Box | null {
    switch (obj.kind) {
      case "ink": {
        const box = boxOfPoints(obj.payload.points, obj.payload.baseWidthPt * 1.5 + 1);
        return box ?? rotatedBox(obj.transform);
      }
      case "connector": {
        const poly = connectorPolyline(obj.payload, manifest);
        return poly ? boxOfPoints(poly, obj.payload.strokeWidthPt + 8) : null;
      }
      default:
        return rotatedBox(obj.transform);
    }
  }

  /** Clears and bulk-loads the R-Tree with every visible object on the page: O(N log N). */
  public rebuildSpatialIndex(manifest: DocumentManifest, activePageId: string): void {
    this.tree.clear();
    const items: SpatialItem[] = [];

    for (const obj of Object.values(manifest.objects)) {
      if (obj.pageId !== activePageId || !obj.visible) continue;
      const layer = manifest.layers[obj.layerId];
      if (!layer || !layer.visible) continue;

      const b = this.getObjectBounds(obj, manifest);
      if (
        !b ||
        !Number.isFinite(b.minX) ||
        !Number.isFinite(b.minY) ||
        !Number.isFinite(b.maxX) ||
        !Number.isFinite(b.maxY)
      ) {
        continue;
      }
      items.push({ ...b, objectId: obj.id });
    }
    this.tree.load(items);
  }

  private compareOrder(a: SceneObject, b: SceneObject, manifest: DocumentManifest): number {
    const la = manifest.layers[a.layerId];
    const lb = manifest.layers[b.layerId];
    const dl = (la?.zIndex ?? 0) - (lb?.zIndex ?? 0);
    if (dl !== 0) return dl;
    const dz = a.zIndex - b.zIndex;
    if (dz !== 0) return dz;
    if (la && a.layerId === b.layerId) {
      return la.objectOrder.indexOf(a.id) - la.objectOrder.indexOf(b.id);
    }
    return 0;
  }

  /** Objects intersecting the viewport, back-to-front. Uses the R-Tree: O(log N + k). */
  public queryVisibleObjects(manifest: DocumentManifest, activePageId: string): SceneObject[] {
    const { panX, panY, zoom } = this.camera;
    const viewportBox = {
      minX: -panX / zoom,
      minY: -panY / zoom,
      maxX: (this.cssWidth - panX) / zoom,
      maxY: (this.cssHeight - panY) / zoom,
    };

    const out: SceneObject[] = [];
    for (const item of this.tree.search(viewportBox)) {
      const obj = manifest.objects[item.objectId];
      if (!obj || obj.pageId !== activePageId || !obj.visible) continue;
      const layer = manifest.layers[obj.layerId];
      if (!layer || !layer.visible) continue;
      out.push(obj);
    }
    out.sort((a, b) => this.compareOrder(a, b, manifest));
    return out;
  }

  /** Topmost object under the point on a visible, unlocked layer. Tolerance defaults to 4 screen px. */
  public hitTest(worldX: number, worldY: number, tolerancePt?: number): SceneObject | null {
    const { manifest, activePageId, camera } = useLuminarStore.getState();
    if (!manifest || !activePageId) return null;

    const tol = tolerancePt ?? 4 / camera.zoom;
    const hits = this.tree.search({
      minX: worldX - tol,
      minY: worldY - tol,
      maxX: worldX + tol,
      maxY: worldY + tol,
    });

    const candidates: SceneObject[] = [];
    for (const item of hits) {
      const obj = manifest.objects[item.objectId];
      if (!obj || !obj.visible) continue;
      const layer = manifest.layers[obj.layerId];
      if (!layer || !layer.visible || layer.locked) continue;
      candidates.push(obj);
    }
    candidates.sort((a, b) => this.compareOrder(b, a, manifest)); // topmost first

    const p = { x: worldX, y: worldY };
    for (const obj of candidates) {
      if (this.pointHitsObject(obj, p, tol, manifest)) return obj;
    }
    return null;
  }

  private pointHitsObject(obj: SceneObject, p: Vec, tol: number, manifest: DocumentManifest): boolean {
    if (obj.kind === "ink") {
      const pts = obj.payload.points;
      const reach = tol + obj.payload.baseWidthPt / 2;
      if (pts.length === 0) return this.pointInBox(obj.transform, p, tol);
      if (pts.length === 1) return Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y) <= reach;
      for (let i = 1; i < pts.length; i++) {
        if (pointSegmentDistance(p, pts[i - 1]!, pts[i]!) <= reach) return true;
      }
      return false;
    }
    if (obj.kind === "connector") {
      const poly = connectorPolyline(obj.payload, manifest);
      if (!poly) return false;
      const reach = tol + obj.payload.strokeWidthPt / 2;
      for (let i = 1; i < poly.length; i++) {
        if (pointSegmentDistance(p, poly[i - 1]!, poly[i]!) <= reach) return true;
      }
      return false;
    }
    return this.pointInBox(obj.transform, p, tol);
  }

  private pointInBox(t: Transform2D, p: Vec, tol: number): boolean {
    const w = t.width * effScale(t.scaleX);
    const h = t.height * effScale(t.scaleY);
    const cx = t.x + t.width / 2;
    const cy = t.y + t.height / 2;
    const rad = (-t.rotationDeg * Math.PI) / 180;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    return Math.abs(lx) <= w / 2 + tol && Math.abs(ly) <= h / 2 + tol;
  }

  // --------------------------------------------------------------------------
  // Render scheduling
  // --------------------------------------------------------------------------

  /** Coalesces draw requests into one requestAnimationFrame. Omit `layers` to redraw everything. */
  public requestRender(layers?: RenderLayers): void {
    if (this.disposed) return;
    if (!layers) {
      this.pending.base = true;
      this.pending.scene = true;
      this.pending.overlay = true;
    } else {
      if (layers.base) this.pending.base = true;
      if (layers.scene) this.pending.scene = true;
      if (layers.overlay) this.pending.overlay = true;
    }
    if (this.rafId === null) this.rafId = requestAnimationFrame(this.frame);
  }

  private frame = (): void => {
    this.rafId = null;
    if (this.disposed) return;
    const p = this.pending;
    this.pending = { base: false, scene: false, overlay: false };
    try {
      if (p.base) this.renderBase();
      if (p.scene) this.renderScene();
      if (p.overlay) this.renderOverlay();
    } catch (err) {
      console.error("ViewportEngine frame failed:", err);
    }
  };

  private applyCamera(ctx: CanvasRenderingContext2D, cam: ViewportCamera): void {
    const s = this.dpr * cam.zoom;
    ctx.setTransform(s, 0, 0, s, this.dpr * cam.panX, this.dpr * cam.panY);
  }

  private clear(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  private activePage(): { manifest: DocumentManifest; page: PageNode; pageId: string } | null {
    const { manifest, activePageId } = useLuminarStore.getState();
    if (!manifest || !activePageId) return null;
    const page = manifest.pages[activePageId];
    return page ? { manifest, page, pageId: activePageId } : null;
  }

  // --------------------------------------------------------------------------
  // Base layer: page sheet, shadow, PDF tiles
  // --------------------------------------------------------------------------

  private renderBase(): void {
    const ctx = this.baseCtx;
    this.clear(ctx, this.baseCanvas);
    const active = this.activePage();
    if (!active) return;
    const { page } = active;
    const cam = this.camera;

    this.applyCamera(ctx, cam);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Shadow offsets and blur are in device pixels and are not affected by the transform.
    ctx.save();
    ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
    ctx.shadowBlur = 24 * this.dpr;
    ctx.shadowOffsetY = 6 * this.dpr;
    ctx.fillStyle = isTransparent(page.backgroundColor) ? "#ffffff" : page.backgroundColor;
    ctx.fillRect(0, 0, page.widthPt, page.heightPt);
    ctx.restore();

    if (page.basePdfAssetHash != null && page.basePdfPageIndex != null) {
      this.drawPdfPage(ctx, page, page.basePdfAssetHash, page.basePdfPageIndex, cam);
    }
  }

  private touchTile(key: string, bmp: ImageBitmap): void {
    this.tiles.delete(key);
    this.tiles.set(key, bmp); // refresh LRU position
  }

  private drawPdfPage(
    ctx: CanvasRenderingContext2D,
    page: PageNode,
    hash: string,
    pageIndex: number,
    cam: ViewportCamera,
  ): void {
    const w = page.widthPt;
    const h = page.heightPt;

    // Low-resolution full-page placeholder keeps the page readable while sharp tiles stream in.
    const thumbKey = `${hash}:${pageIndex}:thumb`;
    const thumb = this.tiles.get(thumbKey);
    if (thumb) {
      this.touchTile(thumbKey, thumb);
      ctx.drawImage(thumb, 0, 0, w, h);
    } else {
      const thumbScale = Math.min(1, 1024 / Math.max(w, h, 1));
      this.requestTile(thumbKey, hash, pageIndex, thumbScale, { x: 0, y: 0, width: w, height: h });
    }

    // Quantize to half-octave buckets so tiles are reused across small zoom changes.
    const target = Math.max(0.0001, cam.zoom * this.dpr);
    const bucket = clamp(Math.pow(2, Math.ceil(Math.log2(target) * 2) / 2), 0.25, 16);
    const tilePt = TILE_PX / bucket;

    const minX = Math.max(0, -cam.panX / cam.zoom);
    const minY = Math.max(0, -cam.panY / cam.zoom);
    const maxX = Math.min(w, (this.cssWidth - cam.panX) / cam.zoom);
    const maxY = Math.min(h, (this.cssHeight - cam.panY) / cam.zoom);
    if (maxX <= minX || maxY <= minY) return;

    const tx0 = Math.floor(minX / tilePt);
    const tx1 = Math.floor((maxX - 1e-6) / tilePt);
    const ty0 = Math.floor(minY / tilePt);
    const ty1 = Math.floor((maxY - 1e-6) / tilePt);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > MAX_VISIBLE_TILES) return;

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const x = tx * tilePt;
        const y = ty * tilePt;
        const tw = Math.min(tilePt, w - x);
        const th = Math.min(tilePt, h - y);
        if (tw <= 0 || th <= 0) continue;

        const key = `${hash}:${pageIndex}:${bucket}:${tx}:${ty}`;
        const bmp = this.tiles.get(key);
        if (bmp) {
          this.touchTile(key, bmp);
          ctx.drawImage(bmp, x, y, tw, th);
        } else {
          this.requestTile(key, hash, pageIndex, bucket, { x, y, width: tw, height: th });
        }
      }
    }
  }

  private requestTile(
    key: string,
    assetHash: string,
    pageIndex: number,
    zoom: number,
    rect: { x: number; y: number; width: number; height: number },
  ): void {
    if (this.disposed || this.tiles.has(key) || this.tilesPending.has(key)) return;
    if (this.tilesInflight >= MAX_INFLIGHT_TILES) return; // retried when an in-flight tile completes
    const failedAt = this.tilesFailed.get(key);
    if (failedAt !== undefined && performance.now() - failedAt < TILE_RETRY_MS) return;

    this.tilesPending.add(key);
    this.tilesInflight++;

    invoke<number[] | ArrayBuffer | Uint8Array>("pdf_render_tile", {
      assetHash,
      pageIndex,
      zoom,
      rect,
    })
      .then(async (res) => {
        let bytes: Uint8Array;
        if (res instanceof Uint8Array) {
          // Copy the view's exact byte range so the Blob contains only this tile's PNG.
          bytes = new Uint8Array(
            res.buffer.slice(res.byteOffset, res.byteOffset + res.byteLength) as ArrayBuffer,
          );
        } else if (res instanceof ArrayBuffer) {
          bytes = new Uint8Array(res);
        } else {
          bytes = Uint8Array.from(res as ArrayLike<number>);
        }
        const bmp = await createImageBitmap(
          new Blob([bytes.buffer as ArrayBuffer], { type: "image/png" }),
        );
        if (this.disposed) {
          bmp.close();
          return;
        }
        this.tiles.set(key, bmp);
        this.tilesFailed.delete(key);
        this.evictTiles();
      })
      .catch((err) => {
        console.warn("PDF tile render failed:", err);
        this.tilesFailed.set(key, performance.now());
      })
      .finally(() => {
        this.tilesPending.delete(key);
        this.tilesInflight--;
        this.requestRender({ base: true });
      });
  }

  private evictTiles(): void {
    if (this.tiles.size <= MAX_TILES) return;
    for (const key of this.tiles.keys()) {
      if (this.tiles.size <= MAX_TILES) break;
      if (key.endsWith(":thumb")) continue;
      this.tiles.get(key)?.close();
      this.tiles.delete(key);
    }
  }

  // --------------------------------------------------------------------------
  // Scene layer: committed objects
  // --------------------------------------------------------------------------

  private renderScene(): void {
    const ctx = this.sceneCtx;
    this.clear(ctx, this.sceneCanvas);
    const active = this.activePage();
    if (!active) return;
    const { manifest, pageId } = active;

    this.applyCamera(ctx, this.camera);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    for (const obj of this.queryVisibleObjects(manifest, pageId)) {
      this.drawObject(ctx, obj, manifest);
    }
  }

  private drawObject(ctx: CanvasRenderingContext2D, obj: SceneObject, manifest: DocumentManifest): void {
    const layer = manifest.layers[obj.layerId];
    if (!layer || !layer.visible || !obj.visible) return;

    ctx.save();
    ctx.globalAlpha = clamp01(layer.opacity) * clamp01(obj.opacity);

    if (obj.kind === "ink") {
      this.drawInk(ctx, obj.payload);
    } else if (obj.kind === "connector") {
      this.drawConnector(ctx, obj.payload, manifest);
    } else {
      const t = obj.transform;
      ctx.translate(t.x + t.width / 2, t.y + t.height / 2);
      ctx.rotate((t.rotationDeg * Math.PI) / 180);
      ctx.scale(t.scaleX || 1, t.scaleY || 1);

      const w = t.width;
      const h = t.height;
      switch (obj.kind) {
        case "text":
          this.drawText(ctx, obj.id, obj.payload, w, h);
          break;
        case "code":
          this.drawCode(ctx, obj.payload, w, h);
          break;
        case "latex":
          this.drawLatex(ctx, obj.payload, w, h);
          break;
        case "image":
          this.drawImagePayload(ctx, obj.payload, w, h);
          break;
        case "svg": {
          const p = obj.payload;
          const css = [
            p.fillOverride ? `path,circle,rect,ellipse,polygon,polyline,text{fill:${p.fillOverride} !important}` : "",
            p.strokeOverride
              ? `path,circle,rect,ellipse,polygon,polyline,line{stroke:${p.strokeOverride} !important}`
              : "",
          ].join("");
          this.drawSvgString(ctx, p.rawSvg, css, w, h);
          break;
        }
        case "node":
          this.drawNode(ctx, obj.payload, w, h);
          break;
        case "frame":
          this.drawFrame(ctx, obj.payload, w, h);
          break;
        case "ai_obj":
          if (obj.payload.visualSvg) this.drawSvgString(ctx, obj.payload.visualSvg, "", w, h);
          else this.drawPlaceholder(ctx, w, h, "AI object");
          break;
      }

      if (obj.errorState) {
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#ef4444";
        ctx.strokeRect(-w / 2, -h / 2, w, h);
      }
    }

    ctx.restore();
  }

  // ---- Text -----------------------------------------------------------------

  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, cacheKey: string): string[] {
    const cached = this.textCache.get(cacheKey);
    if (cached) return cached;

    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      if (paragraph === "") {
        lines.push("");
        continue;
      }
      let line = "";
      for (const word of paragraph.split(" ")) {
        const candidate = line ? `${line} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxWidth || !line) {
          if (!line && ctx.measureText(word).width > maxWidth) {
            // Break an overlong word by characters.
            let chunk = "";
            for (const ch of word) {
              if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
                lines.push(chunk);
                chunk = ch;
              } else {
                chunk += ch;
              }
            }
            line = chunk;
          } else {
            line = candidate;
          }
        } else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }

    if (this.textCache.size >= MAX_TEXT_CACHE) this.textCache.clear();
    this.textCache.set(cacheKey, lines);
    return lines;
  }

  private drawText(ctx: CanvasRenderingContext2D, id: string, p: TextPayload, w: number, h: number): void {
    if (!isTransparent(p.backgroundColor)) {
      ctx.fillStyle = p.backgroundColor;
      ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    const pad = p.paddingPt || 0;
    const font = `${p.fontSizePt}px ${p.fontFamily}`;
    ctx.font = font;
    ctx.textBaseline = "top";
    ctx.fillStyle = p.color;

    const plain = plainText(p.content, p.format);
    const innerW = Math.max(1, w - pad * 2);
    const lines = this.wrapText(ctx, plain, innerW, `t|${id}|${font}|${Math.round(innerW)}|${hashString(plain)}`);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w, h);
    ctx.clip();
    const lineH = p.fontSizePt * 1.35;
    let y = -h / 2 + pad;
    for (const line of lines) {
      if (y > h / 2) break;
      if (line) ctx.fillText(line, -w / 2 + pad, y);
      y += lineH;
    }
    ctx.restore();
  }

  // ---- Code -----------------------------------------------------------------

  private drawCode(ctx: CanvasRenderingContext2D, p: CodePayload, w: number, h: number): void {
    ctx.fillStyle = "#0f172a";
    roundedRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    roundedRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.clip();

    ctx.font = MONO_FONT;
    ctx.textBaseline = "top";
    const lineH = 17;
    const lines = p.source.split("\n");
    const gutter = p.showLineNumbers ? String(lines.length).length * 7.5 + 16 : 8;
    let y = -h / 2 + 8;

    for (let i = 0; i < lines.length && y < h / 2; i++) {
      if (p.showLineNumbers) {
        ctx.fillStyle = "#64748b";
        ctx.fillText(String(i + 1), -w / 2 + 6, y);
      }
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(lines[i] ?? "", -w / 2 + gutter, y);
      y += lineH;
    }

    for (const out of p.outputs) {
      if (y >= h / 2) break;
      if (out.mimeType !== "text/plain") continue;
      ctx.fillStyle = out.outputType === "error" ? "#f87171" : "#94a3b8";
      for (const line of out.data.split("\n")) {
        if (y >= h / 2) break;
        ctx.fillText(line, -w / 2 + gutter, y);
        y += lineH;
      }
    }

    if (p.executionCount != null) {
      ctx.fillStyle = "#64748b";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(`[${p.executionCount}]`, -w / 2 + 6, -h / 2 - 4);
    }
    ctx.restore();
  }

  // ---- LaTeX / SVG / raster images -------------------------------------------

  private getImage(key: string, src: string): CachedImage {
    const hit = this.images.get(key);
    if (hit) return hit;

    const entry: CachedImage = { img: new Image(), ready: false, failed: false };
    entry.img.decoding = "async";
    entry.img.onload = () => {
      entry.ready = true;
      this.requestRender({ scene: true });
    };
    entry.img.onerror = () => {
      entry.failed = true;
      this.requestRender({ scene: true });
    };
    entry.img.src = src;

    if (this.images.size >= MAX_IMAGE_CACHE) {
      const oldest = this.images.keys().next().value;
      if (oldest !== undefined) this.images.delete(oldest);
    }
    this.images.set(key, entry);
    return entry;
  }

  private svgImage(svg: string, css: string): CachedImage {
    const prepared = prepareSvg(svg, css);
    const key = `svg:${hashString(prepared)}`;
    return this.getImage(key, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(prepared)}`);
  }

  private drawSvgString(ctx: CanvasRenderingContext2D, svg: string, css: string, w: number, h: number): void {
    if (!svg.trim()) {
      this.drawPlaceholder(ctx, w, h, "SVG");
      return;
    }
    const entry = this.svgImage(svg, css);
    if (entry.ready) ctx.drawImage(entry.img, -w / 2, -h / 2, w, h);
    else if (entry.failed) this.drawPlaceholder(ctx, w, h, "Invalid SVG");
  }

  private drawLatex(ctx: CanvasRenderingContext2D, p: LatexPayload, w: number, h: number): void {
    const radius = p.frameCornerRadiusPt || 0;
    if (!isTransparent(p.backgroundColor)) {
      ctx.fillStyle = p.backgroundColor;
      roundedRect(ctx, -w / 2, -h / 2, w, h, radius);
      ctx.fill();
    }

    if (!p.compiledSvg.trim()) {
      ctx.fillStyle = p.foregroundColor || "#0f172a";
      ctx.font = "13px ui-monospace, Consolas, monospace";
      ctx.textBaseline = "middle";
      ctx.fillText(p.rawLatex.slice(0, 80), -w / 2 + (p.paddingPt || 0), 0);
    } else {
      const entry = this.svgImage(p.compiledSvg, p.foregroundColor ? `svg{color:${p.foregroundColor}}` : "");
      const pad = p.paddingPt || 0;
      const iw = Math.max(1, w - pad * 2);
      const ih = Math.max(1, h - pad * 2);
      if (entry.ready) {
        const nw = entry.img.naturalWidth || iw;
        const nh = entry.img.naturalHeight || ih;
        const s = Math.min(iw / nw, ih / nh);
        const dw = nw * s;
        const dh = nh * s;
        ctx.drawImage(entry.img, -dw / 2, -dh / 2, dw, dh);
      } else if (entry.failed) {
        this.drawPlaceholder(ctx, w, h, "LaTeX error");
      }
    }

    if (p.frameEnabled) {
      ctx.strokeStyle = p.frameColor;
      ctx.lineWidth = p.frameThicknessPt;
      roundedRect(ctx, -w / 2, -h / 2, w, h, radius);
      ctx.stroke();
    }
  }

  private drawImagePayload(ctx: CanvasRenderingContext2D, p: ImagePayload, w: number, h: number): void {
    const url = this.assetUrlResolver?.(p.assetHash) ?? null;
    if (!url) {
      this.drawPlaceholder(ctx, w, h, "Image");
      return;
    }
    const entry = this.getImage(`img:${p.assetHash}`, url);
    if (entry.failed) {
      this.drawPlaceholder(ctx, w, h, "Image unavailable");
      return;
    }
    if (!entry.ready) return;

    ctx.save();
    ctx.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
    const b = p.brightness > 0 ? p.brightness : 1;
    const c = p.contrast > 0 ? p.contrast : 1;
    if (b !== 1 || c !== 1) ctx.filter = `brightness(${b}) contrast(${c})`;

    if (p.cropRect) {
      const r = p.cropRect;
      ctx.drawImage(entry.img, r.x, r.y, r.w, r.h, -w / 2, -h / 2, w, h);
    } else {
      ctx.drawImage(entry.img, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }

  private drawPlaceholder(ctx: CanvasRenderingContext2D, w: number, h: number, label: string): void {
    ctx.fillStyle = "rgba(148, 163, 184, 0.15)";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = "#64748b";
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 0);
    ctx.textAlign = "start";
  }

  // ---- Annotation node & frame -------------------------------------------------

  private drawNode(ctx: CanvasRenderingContext2D, p: AnnotationNodePayload, w: number, h: number): void {
    ctx.fillStyle = p.backgroundColor;
    roundedRect(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = p.borderColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.save();
    roundedRect(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.clip();
    ctx.fillStyle = "#0f172a";
    ctx.textBaseline = "top";
    const pad = 10;
    let y = -h / 2 + pad;

    if (p.title) {
      ctx.font = "600 14px system-ui, sans-serif";
      ctx.fillText(p.title, -w / 2 + pad, y, w - pad * 2);
      y += 22;
    }
    ctx.font = "13px system-ui, sans-serif";
    const body = plainText(p.bodyMarkdown, "markdown");
    const innerW = Math.max(1, w - pad * 2);
    const lines = this.wrapText(ctx, body, innerW, `n|${Math.round(innerW)}|${hashString(body)}`);
    for (const line of lines) {
      if (y > h / 2) break;
      if (line) ctx.fillText(line, -w / 2 + pad, y);
      y += 18;
    }
    ctx.restore();

    if (p.badgeNumber != null) {
      const r = 10;
      const bx = -w / 2;
      const by = -h / 2;
      ctx.fillStyle = p.borderColor;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(p.badgeNumber), bx, by + 0.5);
      ctx.textAlign = "start";
    }
  }

  private drawFrame(ctx: CanvasRenderingContext2D, p: FramePayload, w: number, h: number): void {
    if (!isTransparent(p.backgroundColor)) {
      ctx.fillStyle = p.backgroundColor;
      ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    ctx.strokeStyle = p.borderColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-w / 2, -h / 2, w, h);

    if (p.title) {
      ctx.fillStyle = p.borderColor;
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.textBaseline = "bottom";
      ctx.fillText(p.title, -w / 2, -h / 2 - 5, w);
    }
  }

  // ---- Ink ----------------------------------------------------------------------

  private drawInk(ctx: CanvasRenderingContext2D, p: InkPayload): void {
    const pts = p.points;
    const n = pts.length;
    if (n === 0) return;

    ctx.strokeStyle = p.color;
    ctx.fillStyle = p.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const widthAt = (pressure: number): number =>
      p.realisticInk && p.styleMode !== "marker"
        ? p.baseWidthPt * (0.35 + 1.15 * clamp(pressure, 0, 1))
        : p.baseWidthPt;

    if (n === 1) {
      ctx.beginPath();
      ctx.arc(pts[0]!.x, pts[0]!.y, widthAt(pts[0]!.pressure) / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (!p.realisticInk || p.styleMode === "marker") {
      ctx.lineWidth = p.baseWidthPt;
      ctx.beginPath();
      ctx.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < n - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
      ctx.lineTo(pts[n - 1]!.x, pts[n - 1]!.y);
      ctx.stroke();
      return;
    }

    // Pressure-sensitive: one quadratic segment per sample, midpoint to midpoint, so joins stay smooth.
    for (let i = 1; i < n; i++) {
      const prev = pts[i - 1]!;
      const cur = pts[i]!;
      const next = i + 1 < n ? pts[i + 1]! : null;
      const startX = i === 1 ? prev.x : (prev.x + cur.x) / 2;
      const startY = i === 1 ? prev.y : (prev.y + cur.y) / 2;
      const endX = next ? (cur.x + next.x) / 2 : cur.x;
      const endY = next ? (cur.y + next.y) / 2 : cur.y;

      ctx.lineWidth = widthAt((prev.pressure + cur.pressure) / 2);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(cur.x, cur.y, endX, endY);
      ctx.stroke();
    }
  }

  // ---- Connectors -----------------------------------------------------------------

  private drawConnector(ctx: CanvasRenderingContext2D, p: ConnectorPayload, manifest: DocumentManifest): void {
    const poly = connectorPolyline(p, manifest);
    if (!poly || poly.length < 2) return;

    ctx.strokeStyle = p.strokeColor;
    ctx.fillStyle = p.strokeColor;
    ctx.lineWidth = p.strokeWidthPt;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (p.dashed) ctx.setLineDash([p.strokeWidthPt * 3, p.strokeWidthPt * 2]);

    ctx.beginPath();
    ctx.moveTo(poly[0]!.x, poly[0]!.y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]!.x, poly[i]!.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const n = poly.length;
    this.drawMarker(ctx, p.startMarker, poly[0]!, poly[Math.min(1, n - 1)]!, p.strokeWidthPt);
    this.drawMarker(ctx, p.endMarker, poly[n - 1]!, poly[Math.max(0, n - 2)]!, p.strokeWidthPt);

    if (p.label) {
      const mid = poly[Math.floor(n / 2)]!;
      ctx.font = "12px system-ui, sans-serif";
      const tw = ctx.measureText(p.label).width;
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.fillRect(mid.x - tw / 2 - 4, mid.y - 9, tw + 8, 18);
      ctx.fillStyle = p.strokeColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.label, mid.x, mid.y);
      ctx.textAlign = "start";
    }
  }

  /** Draws a marker at `tip`, oriented away from `from`. */
  private drawMarker(
    ctx: CanvasRenderingContext2D,
    kind: ConnectorPayload["endMarker"],
    tip: Vec,
    from: Vec,
    strokeWidth: number,
  ): void {
    if (kind === "none") return;
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
    const size = 5 + strokeWidth * 2.5;

    ctx.save();
    ctx.translate(tip.x, tip.y);
    ctx.rotate(angle);
    ctx.beginPath();
    switch (kind) {
      case "arrow":
        ctx.moveTo(0, 0);
        ctx.lineTo(-size, -size * 0.5);
        ctx.lineTo(-size, size * 0.5);
        ctx.closePath();
        break;
      case "dot":
        ctx.arc(-size * 0.35, 0, size * 0.35, 0, Math.PI * 2);
        break;
      case "diamond":
        ctx.moveTo(0, 0);
        ctx.lineTo(-size * 0.6, -size * 0.4);
        ctx.lineTo(-size * 1.2, 0);
        ctx.lineTo(-size * 0.6, size * 0.4);
        ctx.closePath();
        break;
    }
    ctx.fill();
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // Overlay layer: selection chrome and registered painters (live ink, marquee, guides)
  // --------------------------------------------------------------------------

  private renderOverlay(): void {
    const ctx = this.overlayCtx;
    this.clear(ctx, this.overlayCanvas);
    const cam = this.camera;
    this.applyCamera(ctx, cam);

    if (this.drawDefaultSelection) this.drawSelection(ctx, cam);

    const view: OverlayView = {
      camera: cam,
      dpr: this.dpr,
      width: this.cssWidth,
      height: this.cssHeight,
      engine: this,
    };
    for (const painter of this.painters) {
      ctx.save();
      try {
        painter(ctx, view);
      } catch (err) {
        console.error("Overlay painter failed:", err);
      }
      ctx.restore();
    }
  }

  private drawSelection(ctx: CanvasRenderingContext2D, cam: ViewportCamera): void {
    const { manifest, selectedObjectIds } = useLuminarStore.getState();
    if (!manifest || selectedObjectIds.length === 0) return;

    ctx.save();
    ctx.strokeStyle = SELECTION_COLOR;
    ctx.fillStyle = "rgba(59, 130, 246, 0.08)";
    ctx.lineWidth = 1.5 / cam.zoom;

    for (const id of selectedObjectIds) {
      const obj = manifest.objects[id];
      if (!obj) continue;

      if (obj.kind === "ink" || obj.kind === "connector") {
        const b = this.getObjectBounds(obj, manifest);
        if (!b) continue;
        ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
        ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
        ctx.setLineDash([]);
      } else {
        const t = obj.transform;
        const w = t.width * effScale(t.scaleX);
        const h = t.height * effScale(t.scaleY);
        ctx.save();
        ctx.translate(t.x + t.width / 2, t.y + t.height / 2);
        ctx.rotate((t.rotationDeg * Math.PI) / 180);
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

