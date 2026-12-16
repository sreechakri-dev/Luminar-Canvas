import { useCallback, useMemo, useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Layers,
  MoreHorizontal,
  Pencil,
  Check,
  X,
  ShieldCheck,
  GripVertical,
  FileText,
} from "lucide-react";

import {
  useLuminarStore,
  type LayerNode,
  type CommandPatch,
} from "../state/store";

// ============================================================
// TYPES
// ============================================================

interface LayerItemProps {
  layer: LayerNode;
  index: number;
  totalLayers: number;
  isActive: boolean;
  onSelect: () => void;
  onVisibilityToggle: () => void;
  onLockToggle: () => void;
  onOpacityChange: (opacity: number) => void;
  onRename: (name: string) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

interface LayerActionButtonProps {
  icon: typeof Eye;
  label: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  danger?: boolean;
}

// ============================================================
// SMALL COMPONENTS
// ============================================================

function LayerActionButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  danger = false,
}: LayerActionButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-25"
      style={{
        color: danger ? "#EF6464" : "var(--text-secondary)",
      }}
      onMouseEnter={(event) => {
        if (!disabled) {
          event.currentTarget.style.background = danger
            ? "rgba(239,100,100,0.12)"
            : "var(--accent-muted)";
        }
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.background = "transparent";
      }}
    >
      <Icon size={14} strokeWidth={1.9} />
    </button>
  );
}

// ============================================================
// INDIVIDUAL LAYER ITEM
// ============================================================

function LayerItem({
  layer,
  index,
  totalLayers,
  isActive,
  onSelect,
  onVisibilityToggle,
  onLockToggle,
  onOpacityChange,
  onRename,
  onMoveUp,
  onMoveDown,
  onDelete,
}: LayerItemProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(layer.name);
  const [showActions, setShowActions] = useState(false);

  const beginRename = () => {
    if (layer.isProtectedBase) return;

    setDraftName(layer.name);
    setEditing(true);
  };

  const commitRename = () => {
    const normalized = draftName.trim();

    if (normalized && normalized !== layer.name) {
      onRename(normalized);
    }

    setEditing(false);
  };

  const cancelRename = () => {
    setDraftName(layer.name);
    setEditing(false);
  };

  return (
    <div
      className="group relative rounded-xl border transition-all duration-150"
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
      style={{
        background: isActive
          ? "var(--accent-muted)"
          : "var(--bg-surface)",
        borderColor: isActive
          ? "var(--accent-primary)"
          : "var(--border-subtle)",
        opacity: layer.visible ? 1 : 0.65,
      }}
    >
      {/* MAIN LAYER ROW */}

      <div
        className="flex min-h-[48px] items-center gap-2 px-2.5"
        onClick={() => {
          if (!editing) onSelect();
        }}
      >
        {/* DRAG HANDLE */}

        <GripVertical
          size={14}
          className="shrink-0 cursor-grab"
          style={{ color: "var(--text-secondary)", opacity: 0.45 }}
        />

        {/* LAYER ICON */}

        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: layer.isProtectedBase
              ? "rgba(245,158,11,0.12)"
              : "var(--bg-elevated)",
            color: layer.isProtectedBase
              ? "#D69E36"
              : isActive
                ? "var(--accent-primary)"
                : "var(--text-secondary)",
          }}
        >
          {layer.isProtectedBase ? (
            <FileText size={15} />
          ) : (
            <Layers size={15} />
          )}
        </div>

        {/* NAME AND METADATA */}

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
          {editing ? (
            <div
              className="flex items-center gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <input
                autoFocus
                value={draftName}
                onChange={(event) =>
                  setDraftName(event.target.value)
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    commitRename();
                  }

                  if (event.key === "Escape") {
                    cancelRename();
                  }
                }}
                onBlur={commitRename}
                className="h-6 min-w-0 w-full rounded-md border px-1.5 text-[11px] outline-none"
                style={{
                  background: "var(--bg-elevated)",
                  borderColor: "var(--accent-primary)",
                  color: "var(--text-primary)",
                }}
              />

              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={commitRename}
                className="text-emerald-400"
                title="Confirm rename"
              >
                <Check size={13} />
              </button>

              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={cancelRename}
                style={{ color: "var(--text-secondary)" }}
                title="Cancel rename"
              >
                <X size={13} />
              </button>
            </div>
          ) : (
            <div
              className="flex min-w-0 items-center gap-1.5"
              onDoubleClick={(event) => {
                event.stopPropagation();
                beginRename();
              }}
              title={
                layer.isProtectedBase
                  ? layer.name
                  : "Double-click to rename"
              }
            >
              <span
                className="truncate text-[11px] font-medium"
                style={{
                  color: "var(--text-primary)",
                }}
              >
                {layer.name}
              </span>

              {layer.isProtectedBase && (
                <span
                  className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wide"
                  style={{
                    background: "rgba(245,158,11,0.12)",
                    color: "#D69E36",
                  }}
                >
                  <ShieldCheck size={9} />
                  Protected
                </span>
              )}
            </div>
          )}

          <div
            className="flex items-center gap-2 text-[9px]"
            style={{ color: "var(--text-secondary)" }}
          >
            <span>
              {layer.objectOrder.length}{" "}
              {layer.objectOrder.length === 1 ? "object" : "objects"}
            </span>

            <span className="opacity-40">•</span>

            <span>
              {Math.round(layer.opacity * 100)}%
            </span>

            {!layer.visible && (
              <>
                <span className="opacity-40">•</span>
                <span>Hidden</span>
              </>
            )}
          </div>
        </div>

        {/* VISIBILITY */}

        <LayerActionButton
          icon={layer.visible ? Eye : EyeOff}
          label={layer.visible ? "Hide layer" : "Show layer"}
          onClick={(event) => {
            event.stopPropagation();
            onVisibilityToggle();
          }}
        />

        {/* LOCK */}

        <LayerActionButton
          icon={layer.locked ? Lock : Unlock}
          label={layer.locked ? "Unlock layer" : "Lock layer"}
          onClick={(event) => {
            event.stopPropagation();
            onLockToggle();
          }}
        />
      </div>

      {/* LAYER CONTROLS */}

      <div
        className="flex items-center justify-between gap-2 border-t px-3 py-2"
        style={{ borderColor: "var(--border-subtle)" }}
        onClick={(event) => event.stopPropagation()}
      >
        {/* OPACITY */}

        <div className="flex flex-1 items-center gap-2">
          <span
            className="w-12 shrink-0 text-[9px]"
            style={{ color: "var(--text-secondary)" }}
          >
            Opacity
          </span>

          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={layer.opacity}
            onChange={(event) =>
              onOpacityChange(Number(event.target.value))
            }
            aria-label={`${layer.name} opacity`}
            className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full accent-[var(--accent-primary)]"
            style={{
              background: "var(--border-subtle)",
            }}
          />

          <span
            className="w-8 text-right font-mono text-[9px]"
            style={{ color: "var(--text-secondary)" }}
          >
            {Math.round(layer.opacity * 100)}%
          </span>
        </div>

        {/* ORDER CONTROLS */}

        <div className="flex items-center gap-0.5">
          <LayerActionButton
            icon={ChevronUp}
            label="Move layer up"
            disabled={index === 0}
            onClick={(event) => {
              event.stopPropagation();
              onMoveUp();
            }}
          />

          <LayerActionButton
            icon={ChevronDown}
            label="Move layer down"
            disabled={index === totalLayers - 1}
            onClick={(event) => {
              event.stopPropagation();
              onMoveDown();
            }}
          />

          {!layer.isProtectedBase && (
            <LayerActionButton
              icon={Trash2}
              label="Delete layer"
              danger
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
            />
          )}

          {!layer.isProtectedBase && (
            <LayerActionButton
              icon={Pencil}
              label="Rename layer"
              onClick={(event) => {
                event.stopPropagation();
                beginRename();
              }}
            />
          )}
        </div>
      </div>

      {/* ACTIVE INDICATOR */}

      {isActive && (
        <div
          className="absolute bottom-2 left-0 top-2 w-[2px] rounded-r"
          style={{ background: "var(--accent-primary)" }}
        />
      )}
    </div>
  );
}

// ============================================================
// MAIN LAYER PANEL
// ============================================================

export default function LayerPanel() {
  const {
    manifest,
    activePageId,
    activeLayerId,
    layerPanelOpen,
    zenMode,
    selectedObjectIds,
    setActiveLayer,
    toggleLayerPanel,
    applyPatch,
    notify,
  } = useLuminarStore();

  const [showAddMenu, setShowAddMenu] = useState(false);

  // ==========================================================
  // PAGE AND LAYER DATA
  // ==========================================================

  const activePage = useMemo(() => {
    if (!manifest || !activePageId) return null;

    return manifest.pages[activePageId] ?? null;
  }, [manifest, activePageId]);

  const orderedLayers = useMemo(() => {
    if (!manifest || !activePage) return [];

    return [...activePage.layerOrder]
      .reverse()
      .map((layerId) => manifest.layers[layerId])
      .filter(
        (layer): layer is LayerNode =>
          !!layer && layer.pageId === activePage.id,
      );
  }, [manifest, activePage]);

  const activeLayer = activeLayerId
    ? manifest?.layers[activeLayerId]
    : undefined;

  // ==========================================================
  // UPDATE LAYER
  // ==========================================================

  const updateLayer = useCallback(
    async (
      layer: LayerNode,
      changes: Partial<LayerNode>,
    ) => {
      const after: LayerNode = {
        ...layer,
        ...changes,
      };

      try {
        await applyPatch({
          type: "UpdateLayer",
          layerId: layer.id,
          before: layer,
          after,
        });

      } catch (error) {
        notify(`Could not update layer: ${String(error)}`);
      }
    },
    [applyPatch, notify],
  );

  // ==========================================================
  // VISIBILITY
  // ==========================================================

  const handleVisibilityToggle = useCallback(
    async (layer: LayerNode) => {
      await updateLayer(layer, {
        visible: !layer.visible,
      });
    },
    [updateLayer],
  );

  // ==========================================================
  // LOCK
  // ==========================================================

  const handleLockToggle = useCallback(
    async (layer: LayerNode) => {
      await updateLayer(layer, {
        locked: !layer.locked,
      });
    },
    [updateLayer],
  );

  // ==========================================================
  // OPACITY
  // ==========================================================

  const handleOpacityChange = useCallback(
    async (layer: LayerNode, opacity: number) => {
      await updateLayer(layer, {
        opacity: Math.max(0, Math.min(1, opacity)),
      });
    },
    [updateLayer],
  );

  // ==========================================================
  // RENAME
  // ==========================================================

  const handleRename = useCallback(
    async (layer: LayerNode, name: string) => {
      await updateLayer(layer, { name });
      notify(`Layer renamed to "${name}"`);
    },
    [updateLayer, notify],
  );

  // ==========================================================
  // REORDER LAYERS
  // ==========================================================

  const handleReorder = useCallback(
    async (
      layer: LayerNode,
      direction: "up" | "down",
    ) => {
      if (!manifest || !activePage) return;

      const beforeOrder = [...activePage.layerOrder];

      const visualOrder = [...beforeOrder].reverse();

      const visualIndex = visualOrder.indexOf(layer.id);

      if (visualIndex === -1) return;

      const targetIndex =
        direction === "up"
          ? visualIndex - 1
          : visualIndex + 1;

      if (
        targetIndex < 0 ||
        targetIndex >= visualOrder.length
      ) {
        return;
      }

      const [movedLayer] = visualOrder.splice(visualIndex, 1);

      visualOrder.splice(targetIndex, 0, movedLayer);

      const afterOrder = [...visualOrder].reverse();

      try {
        await applyPatch({
          type: "ReorderLayers",
          pageId: activePage.id,
          beforeOrder,
          afterOrder,
        });

        notify(
          direction === "up"
            ? "Layer moved up"
            : "Layer moved down",
        );
      } catch (error) {
        notify(`Could not reorder layer: ${String(error)}`);
      }
    },
    [manifest, activePage, applyPatch, notify],
  );

  // ==========================================================
  // ADD NEW LAYER
  // ==========================================================

  const handleAddLayer = useCallback(
    async (name = "New Annotation Layer") => {
      if (!manifest || !activePage) {
        notify("Create or open a document first");
        return;
      }

      const id = crypto.randomUUID();

      const maxZIndex = Math.max(
        -1,
        ...activePage.layerOrder.map(
          (layerId) =>
            manifest.layers[layerId]?.zIndex ?? -1,
        ),
      );

      const newLayer: LayerNode = {
        id,
        pageId: activePage.id,
        name,
        zIndex: maxZIndex + 1,
        visible: true,
        locked: false,
        opacity: 1,
        isProtectedBase: false,
        objectOrder: [],
      };

      try {
        await applyPatch({
          type: "AddLayer",
          layer: newLayer,
        });

        setActiveLayer(id);
        setShowAddMenu(false);

        notify(`Created layer "${name}"`);
      } catch (error) {
        notify(`Could not create layer: ${String(error)}`);
      }
    },
    [
      manifest,
      activePage,
      applyPatch,
      setActiveLayer,
      notify,
    ],
  );

  // ==========================================================
  // DELETE LAYER
  // ==========================================================

  const handleDeleteLayer = useCallback(
    async (layer: LayerNode) => {
      if (layer.isProtectedBase) {
        notify("The protected PDF base layer cannot be deleted");
        return;
      }

      if (!manifest || !activePage) return;

      /*
       * The current CommandPatch contract does not define
       * DeleteLayer. Only AddLayer, UpdateLayer and
       * ReorderLayers are supported.
       *
       * Sending an invented DeleteLayer patch would violate
       * the Rust/TypeScript IPC contract.
       *
       * Layer deletion must be implemented in the document
       * engine before this action can safely be enabled.
       */

      notify(
        "Layer deletion is not yet supported by the document engine",
      );
    },
    [manifest, activePage, notify],
  );

  // ==========================================================
  // PANEL VISIBILITY
  // ==========================================================

  if (!layerPanelOpen || zenMode) {
    return null;
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <aside
      className="gpu-layer fixed bottom-4 right-4 top-[58px] z-[90] flex w-[290px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl"
      style={{
        background: "var(--bg-elevated)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--panel-shadow)",
        animation: "luminar-panel-enter 180ms ease-out",
      }}
    >
      {/* ======================================================
          HEADER
          ====================================================== */}

      <div
        className="flex h-[52px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{
              background: "var(--accent-muted)",
              color: "var(--accent-primary)",
            }}
          >
            <Layers size={15} />
          </div>

          <div>
            <h2
              className="text-[12px] font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              Layers
            </h2>

            <p
              className="text-[9px]"
              style={{ color: "var(--text-secondary)" }}
            >
              Document structure
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Add annotation layer"
            aria-label="Add annotation layer"
            onClick={() => handleAddLayer()}
            disabled={!activePage}
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-30"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={(event) => {
              event.currentTarget.style.background =
                "var(--accent-muted)";
              event.currentTarget.style.color =
                "var(--accent-primary)";
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.background =
                "transparent";
              event.currentTarget.style.color =
                "var(--text-secondary)";
            }}
          >
            <Plus size={16} />
          </button>

          <button
            type="button"
            title="Close layer panel"
            aria-label="Close layer panel"
            onClick={toggleLayerPanel}
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={(event) => {
              event.currentTarget.style.background =
                "var(--accent-muted)";
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.background =
                "transparent";
            }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* ======================================================
          DOCUMENT INFORMATION
          ====================================================== */}

      <div
        className="flex shrink-0 items-center justify-between border-b px-4 py-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="min-w-0">
          <p
            className="truncate text-[11px] font-medium"
            style={{ color: "var(--text-primary)" }}
          >
            {manifest?.title || "No document"}
          </p>

          <p
            className="mt-0.5 text-[9px]"
            style={{ color: "var(--text-secondary)" }}
          >
            {activePage
              ? `Page ${activePage.index + 1} · ${activePage.orientation}`
              : "No active page"}
          </p>
        </div>

        <span
          className="rounded-md px-2 py-1 text-[9px] font-medium"
          style={{
            background: "var(--accent-muted)",
            color: "var(--accent-primary)",
          }}
        >
          {orderedLayers.length} layers
        </span>
      </div>

      {/* ======================================================
          ADD LAYER MENU
          ====================================================== */}

      {showAddMenu && (
        <div
          className="absolute right-3 top-[47px] z-[120] w-48 rounded-xl border p-1.5 shadow-xl"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {[
            "New Annotation Layer",
            "Handwriting Layer",
            "Text Layer",
            "Diagram Layer",
          ].map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => void handleAddLayer(name)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[11px] transition-colors"
              style={{ color: "var(--text-primary)" }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background =
                  "var(--accent-muted)";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background =
                  "transparent";
              }}
            >
              <Plus
                size={13}
                style={{ color: "var(--accent-primary)" }}
              />
              {name}
            </button>
          ))}
        </div>
      )}

      {/* ======================================================
          LAYER LIST HEADER
          ====================================================== */}

      <div
        className="flex shrink-0 items-center justify-between px-4 py-2"
      >
        <span
          className="text-[9px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-secondary)" }}
        >
          Layer stack
        </span>

        <span
          className="text-[9px]"
          style={{ color: "var(--text-secondary)" }}
        >
          Top to bottom
        </span>
      </div>

      {/* ======================================================
          LAYER LIST
          ====================================================== */}

      <div className="luminar-scroll flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {!manifest || !activePage ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{
                background: "var(--bg-surface)",
                color: "var(--text-secondary)",
              }}
            >
              <Layers size={22} />
            </div>

            <div>
              <p
                className="text-[11px] font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                No active document
              </p>

              <p
                className="mt-1 text-[10px]"
                style={{ color: "var(--text-secondary)" }}
              >
                Create or open a document to manage layers.
              </p>
            </div>
          </div>
        ) : orderedLayers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Layers
              size={26}
              style={{ color: "var(--text-secondary)" }}
            />

            <p
              className="text-[11px]"
              style={{ color: "var(--text-secondary)" }}
            >
              No layers on this page.
            </p>

            <button
              type="button"
              onClick={() => void handleAddLayer()}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-medium"
              style={{
                background: "var(--accent-muted)",
                color: "var(--accent-primary)",
              }}
            >
              <Plus size={13} />
              Add first layer
            </button>
          </div>
        ) : (
          orderedLayers.map((layer, index) => (
            <LayerItem
              key={layer.id}
              layer={layer}
              index={index}
              totalLayers={orderedLayers.length}
              isActive={activeLayerId === layer.id}
              onSelect={() => setActiveLayer(layer.id)}
              onVisibilityToggle={() =>
                void handleVisibilityToggle(layer)
              }
              onLockToggle={() =>
                void handleLockToggle(layer)
              }
              onOpacityChange={(opacity) =>
                void handleOpacityChange(layer, opacity)
              }
              onRename={(name) =>
                void handleRename(layer, name)
              }
              onMoveUp={() =>
                void handleReorder(layer, "up")
              }
              onMoveDown={() =>
                void handleReorder(layer, "down")
              }
              onDelete={() =>
                void handleDeleteLayer(layer)
              }
            />
          ))
        )}
      </div>

      {/* ======================================================
          FOOTER
          ====================================================== */}

      <div
        className="flex shrink-0 items-center justify-between border-t px-4 py-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: "#4ADE80" }}
          />

          <span
            className="text-[9px]"
            style={{ color: "var(--text-secondary)" }}
          >
            Local document layers
          </span>
        </div>

        <span
          className="text-[9px] font-mono"
          style={{ color: "var(--text-secondary)" }}
        >
          {selectedObjectIds.length} selected
        </span>
      </div>

      {/* ======================================================
          PANEL ANIMATION
          ====================================================== */}

      <style>
        {`
          @keyframes luminar-panel-enter {
            from {
              opacity: 0;
              transform: translate3d(12px, 0, 0);
            }

            to {
              opacity: 1;
              transform: translate3d(0, 0, 0);
            }
          }
        `}
      </style>
    </aside>
  );
}

