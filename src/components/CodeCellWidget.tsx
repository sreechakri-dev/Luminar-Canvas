import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { codeToHtml } from "shiki";
import {
  Code2,
  Copy,
  Check,
  Eye,
  Pencil,
  Hash,
  ChevronDown,
  ChevronUp,
  Terminal,
  Image as ImageIcon,
  AlertCircle,
  Loader2,
  Save,
  X,
  Link2,
} from "lucide-react";

import { useLuminarStore } from "../state/store";
import type {
  CodePayload,
  CodeOutputItem,
  SceneObject,
} from "../state/store";

type CodeSceneObject = Extract<SceneObject, { kind: "code" }>;

interface CodeCellWidgetProps {
  obj: CodeSceneObject;
  selected?: boolean;
  style?: React.CSSProperties;
  onSelect?: (objectId: string) => void;
  onConnectorAnchor?: (
    objectId: string,
    anchor: ConnectorAnchor,
  ) => void;
}

type ConnectorAnchor = "top" | "right" | "bottom" | "left";

type CodeTheme = "github-dark" | "github-light";

const LANGUAGE_ALIASES: Record<string, string> = {
  py: "python",
  python3: "python",
  js: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  rs: "rust",
  cpp: "cpp",
  "c++": "cpp",
  cxx: "cpp",
  c: "c",
  cs: "csharp",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  yml: "yaml",
  md: "markdown",
  jsonc: "json",
  ipynb: "python",
  plaintext: "text",
  txt: "text",
};

const SUPPORTED_LANGUAGES = new Set([
  "python",
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "rust",
  "cpp",
  "c",
  "java",
  "csharp",
  "go",
  "ruby",
  "php",
  "swift",
  "kotlin",
  "bash",
  "shell",
  "sql",
  "html",
  "css",
  "scss",
  "json",
  "yaml",
  "toml",
  "xml",
  "markdown",
  "diff",
  "dockerfile",
  "text",
]);

const connectorAnchors: ConnectorAnchor[] = [
  "top",
  "right",
  "bottom",
  "left",
];

function getPayload(obj: CodeSceneObject): CodePayload {
  return obj.payload as CodePayload;
}

function normalizeLanguage(language: string): string {
  const normalized = language.trim().toLowerCase();
  const alias = LANGUAGE_ALIASES[normalized] ?? normalized;

  return SUPPORTED_LANGUAGES.has(alias) ? alias : "text";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeSvg(svgSource: string): string {
  if (
    typeof window === "undefined" ||
    typeof DOMParser === "undefined"
  ) {
    return "";
  }

  try {
    const parser = new DOMParser();
    const document = parser.parseFromString(
      svgSource,
      "image/svg+xml",
    );

    if (document.querySelector("parsererror")) return "";

    const root = document.documentElement;

    if (
      root.tagName.toLowerCase() !== "svg" ||
      root.namespaceURI !== "http://www.w3.org/2000/svg"
    ) {
      return "";
    }

    const forbiddenElements = [
      "script",
      "foreignObject",
      "iframe",
      "object",
      "embed",
      "audio",
      "video",
      "style",
    ];

    forbiddenElements.forEach((tag) => {
      document.querySelectorAll(tag).forEach((element) => {
        element.remove();
      });
    });

    const allElements = [
      root,
      ...Array.from(root.querySelectorAll("*")),
    ];

    for (const element of allElements) {
      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim().toLowerCase();

        if (name.startsWith("on")) {
          element.removeAttribute(attribute.name);
          continue;
        }

        if (
          ["href", "xlink:href", "src"].includes(name) &&
          (
            value.startsWith("javascript:") ||
            value.startsWith("data:text/html") ||
            value.startsWith("http:") ||
            value.startsWith("https:") ||
            value.startsWith("//")
          )
        ) {
          element.removeAttribute(attribute.name);
          continue;
        }

        if (
          name === "style" &&
          (
            value.includes("javascript:") ||
            value.includes("expression(") ||
            value.includes("@import") ||
            value.includes("url(")
          )
        ) {
          element.removeAttribute(attribute.name);
        }
      }
    }

    return new XMLSerializer().serializeToString(root);
  } catch {
    return "";
  }
}

function getOutputText(data: string): string {
  try {
    const parsed = JSON.parse(data);

    if (typeof parsed === "string") return parsed;

    if (Array.isArray(parsed)) {
      return parsed.join("");
    }

    return JSON.stringify(parsed, null, 2);
  } catch {
    return data;
  }
}

function getBase64ImageSource(data: string): string {
  const trimmed = data.trim();

  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }

  return `data:image/png;base64,${trimmed.replace(/\s/g, "")}`;
}

function getObjectStyle(
  obj: CodeSceneObject,
  suppliedStyle?: React.CSSProperties,
): React.CSSProperties {
  const transform = obj.transform;

  return {
    position: "absolute",
    left: transform.x,
    top: transform.y,
    width: transform.width,
    height: transform.height,
    transform: `rotate(${transform.rotationDeg}deg) scale(${transform.scaleX}, ${transform.scaleY})`,
    transformOrigin: "center center",
    opacity: obj.opacity,
    visibility: obj.visible ? "visible" : "hidden",
    pointerEvents: obj.visible ? "auto" : "none",
    ...suppliedStyle,
  };
}

function OutputItem({
  output,
  index,
}: {
  output: CodeOutputItem;
  index: number;
}) {
  const [expanded, setExpanded] = useState(true);
  const [htmlFrameHeight, setHtmlFrameHeight] = useState(180);

  const isError = output.outputType === "error";

  if (output.mimeType === "text/plain") {
    const text = getOutputText(output.data);

    return (
      <div
        key={index}
        className={`overflow-hidden rounded-lg border ${
          isError
            ? "border-red-400/20 bg-red-950/20"
            : "border-white/[0.07] bg-[#10141b]"
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full items-center justify-between px-3 py-2 text-left"
        >
          <span
            className={`flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider ${
              isError ? "text-red-300" : "text-slate-500"
            }`}
          >
            <Terminal size={12} />
            {isError ? "Error output" : "Console output"}
          </span>

          {expanded ? (
            <ChevronUp size={13} className="text-slate-600" />
          ) : (
            <ChevronDown size={13} className="text-slate-600" />
          )}
        </button>

        {expanded && (
          <pre
            className={`max-h-64 overflow-auto border-t px-3 py-2.5 font-mono text-[11px] leading-relaxed ${
              isError
                ? "border-red-400/10 text-red-200"
                : "border-white/[0.06] text-slate-300"
            }`}
          >
            {text}
          </pre>
        )}
      </div>
    );
  }

  if (output.mimeType === "image/png") {
    return (
      <div
        key={index}
        className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#10141b]"
      >
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
          <ImageIcon size={12} className="text-slate-500" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Plot output
          </span>
        </div>

        <div className="flex justify-center overflow-auto p-3">
          <img
            src={getBase64ImageSource(output.data)}
            alt="Notebook image output"
            loading="lazy"
            className="max-h-[420px] max-w-full object-contain"
            draggable={false}
          />
        </div>
      </div>
    );
  }

  if (output.mimeType === "image/svg+xml") {
    const sanitizedSvg = sanitizeSvg(output.data);

    return (
      <div
        key={index}
        className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#10141b]"
      >
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
          <ImageIcon size={12} className="text-slate-500" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            SVG plot
          </span>
        </div>

        <div className="flex justify-center overflow-auto p-3">
          {sanitizedSvg ? (
            <div
              className="max-w-full [&_svg]:h-auto [&_svg]:max-h-[420px] [&_svg]:max-w-full"
              dangerouslySetInnerHTML={{
                __html: sanitizedSvg,
              }}
            />
          ) : (
            <p className="text-xs text-amber-300/70">
              SVG output could not be safely rendered.
            </p>
          )}
        </div>
      </div>
    );
  }

  if (output.mimeType === "text/html") {
    const html = getOutputText(output.data);

    const sandboxDocument = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:;">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin: 0; padding: 12px; color: #d1d5db; background: #10141b; font: 13px system-ui, sans-serif; overflow-wrap: anywhere; }
  img, svg { max-width: 100%; height: auto; }
  table { border-collapse: collapse; max-width: 100%; }
  td, th { border: 1px solid #475569; padding: 5px 8px; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
</head>
<body>${html}</body>
</html>`;

    return (
      <div
        key={index}
        className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#10141b]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            HTML output
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setHtmlFrameHeight((height) =>
                  Math.max(100, height - 40),
                )
              }
              aria-label="Decrease HTML preview height"
              className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200"
            >
              <ChevronUp size={12} />
            </button>
            <button
              type="button"
              onClick={() =>
                setHtmlFrameHeight((height) =>
                  Math.min(600, height + 40),
                )
              }
              aria-label="Increase HTML preview height"
              className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200"
            >
              <ChevronDown size={12} />
            </button>
          </div>
        </div>

        <iframe
          title="Notebook HTML output"
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={sandboxDocument}
          style={{ height: htmlFrameHeight }}
          className="block w-full border-0 bg-[#10141b]"
        />
      </div>
    );
  }

  return (
    <div
      key={index}
      className="rounded-lg border border-white/[0.07] bg-[#10141b] px-3 py-2 text-[11px] text-slate-500"
    >
      Unsupported notebook output: {output.mimeType}
    </div>
  );
}

export default function CodeCellWidget({
  obj,
  selected = false,
  style,
  onSelect,
  onConnectorAnchor,
}: CodeCellWidgetProps) {
  const payload = getPayload(obj);

  const applyPatch = useLuminarStore(
    (state) => state.applyPatch,
  );
  const notify = useLuminarStore(
    (state) => state.notify,
  );

  const [isEditing, setIsEditing] = useState(false);
  const [draftSource, setDraftSource] = useState(payload.source);
  const [showLineNumbers, setShowLineNumbers] = useState(
    payload.showLineNumbers,
  );
  const [highlightedHtml, setHighlightedHtml] = useState("");
  const [highlightError, setHighlightError] = useState(false);
  const [isHighlighting, setIsHighlighting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [outputsExpanded, setOutputsExpanded] = useState(true);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRequestRef = useRef(0);

  const language = normalizeLanguage(payload.language || "text");

  const theme: CodeTheme =
    document.documentElement.dataset.theme === "light"
      ? "github-light"
      : "github-dark";

  const lineCount = useMemo(
    () => Math.max(1, draftSource.split("\n").length),
    [draftSource],
  );

  const lineNumberWidth = useMemo(
    () => `${Math.max(3, String(lineCount).length)}ch`,
    [lineCount],
  );

  useEffect(() => {
    setDraftSource(payload.source);
    setShowLineNumbers(payload.showLineNumbers);
  }, [
    obj.id,
    payload.source,
    payload.showLineNumbers,
  ]);

  useEffect(() => {
    if (isEditing) return;

    let cancelled = false;
    const requestId = ++highlightRequestRef.current;

    const renderCode = async () => {
      setIsHighlighting(true);
      setHighlightError(false);

      try {
        const html = await codeToHtml(payload.source || " ", {
          lang: language,
          theme,
          transformers: [
            {
              pre(node) {
                node.properties = {
                  ...node.properties,
                  style: [
                    "margin:0",
                    "padding:12px 14px",
                    "background:transparent",
                    "font-size:12px",
                    "line-height:1.65",
                    "overflow-x:auto",
                    "tab-size:4",
                  ].join(";"),
                };
              },
            },
          ],
        });

        if (
          !cancelled &&
          requestId === highlightRequestRef.current
        ) {
          setHighlightedHtml(html);
        }
      } catch {
        if (
          !cancelled &&
          requestId === highlightRequestRef.current
        ) {
          setHighlightError(true);
          setHighlightedHtml("");
        }
      } finally {
        if (
          !cancelled &&
          requestId === highlightRequestRef.current
        ) {
          setIsHighlighting(false);
        }
      }
    };

    void renderCode();

    return () => {
      cancelled = true;
    };
  }, [
    payload.source,
    language,
    theme,
    isEditing,
  ]);

  useEffect(() => {
    if (!isEditing || !textareaRef.current) return;

    const textarea = textareaRef.current;
    textarea.focus();
    textarea.setSelectionRange(
      textarea.value.length,
      textarea.value.length,
    );
  }, [isEditing]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(payload.source);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      notify("Unable to copy source to clipboard.");
    }
  }, [payload.source, notify]);

  const handleSave = useCallback(async () => {
    if (draftSource === payload.source) {
      setIsEditing(false);
      return;
    }

    const updatedObject: CodeSceneObject = {
      ...obj,
      payload: {
        ...payload,
        source: draftSource,
      },
    };

    setIsSaving(true);

    try {
      await applyPatch({
        type: "UpdateObject",
        objectId: obj.id,
        before: obj,
        after: updatedObject,
      });

      setIsEditing(false);
      notify("Code cell updated.");
    } catch (error) {
      notify(
        error instanceof Error
          ? `Unable to update code cell: ${error.message}`
          : "Unable to update code cell.",
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    draftSource,
    payload,
    obj,
    applyPatch,
    notify,
  ]);

  const handleCancelEdit = useCallback(() => {
    setDraftSource(payload.source);
    setIsEditing(false);
  }, [payload.source]);

  const handleLineNumberToggle = useCallback(async () => {
    const nextValue = !showLineNumbers;
    setShowLineNumbers(nextValue);

    const updatedObject: CodeSceneObject = {
      ...obj,
      payload: {
        ...payload,
        showLineNumbers: nextValue,
      },
    };

    try {
      await applyPatch({
        type: "UpdateObject",
        objectId: obj.id,
        before: obj,
        after: updatedObject,
      });
    } catch {
      setShowLineNumbers(!nextValue);
      notify("Unable to update line-number preference.");
    }
  }, [
    showLineNumbers,
    obj,
    payload,
    applyPatch,
    notify,
  ]);

  const handleEnterEditMode = useCallback(() => {
    setDraftSource(payload.source);
    setIsEditing(true);
  }, [payload.source]);

  const handleConnectorClick = useCallback(
    (anchor: ConnectorAnchor) => {
      onConnectorAnchor?.(obj.id, anchor);
    },
    [onConnectorAnchor, obj.id],
  );

  const outputs = payload.outputs ?? [];

  const objectStyle = getObjectStyle(obj, style);

  return (
    <article
      data-scene-object-id={obj.id}
      data-scene-object-kind="code"
      className={`group/code-cell flex min-h-0 flex-col overflow-visible rounded-xl border bg-[#171c25] text-slate-200 shadow-xl shadow-black/20 transition-[border-color,box-shadow] ${
        selected
          ? "border-violet-400/70 ring-2 ring-violet-400/20"
          : "border-white/10 hover:border-white/20"
      }`}
      style={objectStyle}
      onPointerDown={() => onSelect?.(obj.id)}
    >
      {/* Connector anchor ports */}
      {connectorAnchors.map((anchor) => (
        <button
          key={anchor}
          type="button"
          aria-label={`Connector anchor ${anchor}`}
          title={`Connect from ${anchor}`}
          data-connector-anchor={anchor}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            handleConnectorClick(anchor);
          }}
          className={`absolute z-20 h-3 w-3 rounded-full border-2 border-violet-300 bg-[#171c25] opacity-0 shadow-md shadow-black/40 transition hover:scale-125 hover:bg-violet-300 group-hover/code-cell:opacity-100 ${
            anchor === "top"
              ? "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2"
              : anchor === "right"
                ? "right-0 top-1/2 translate-x-1/2 -translate-y-1/2"
                : anchor === "bottom"
                  ? "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2"
                  : "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2"
          }`}
        />
      ))}

      {/* Header */}
      <header className="flex min-h-10 shrink-0 items-center gap-2 rounded-t-xl border-b border-white/[0.07] bg-[#1d2430] px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Code2
            size={14}
            className="shrink-0 text-violet-300"
          />

          <span className="rounded-md border border-violet-400/15 bg-violet-500/10 px-2 py-1 font-mono text-[10px] font-semibold lowercase tracking-wide text-violet-200">
            {language}
          </span>

          {payload.executionCount != null && (
            <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-slate-500">
              <span>In</span>
              <span className="text-slate-300">
                [{payload.executionCount}]
              </span>
              <span>:</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title={
              showLineNumbers
                ? "Hide line numbers"
                : "Show line numbers"
            }
            aria-label="Toggle line numbers"
            aria-pressed={showLineNumbers}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              void handleLineNumberToggle();
            }}
            className={`rounded-md p-1.5 transition ${
              showLineNumbers
                ? "bg-violet-500/15 text-violet-300"
                : "text-slate-500 hover:bg-white/5 hover:text-slate-200"
            }`}
          >
            <Hash size={13} />
          </button>

          <button
            type="button"
            title="Copy source"
            aria-label="Copy source"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              void handleCopy();
            }}
            className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/5 hover:text-slate-200"
          >
            {copied ? (
              <Check size={13} className="text-emerald-400" />
            ) : (
              <Copy size={13} />
            )}
          </button>

          <div className="mx-1 h-4 w-px bg-white/10" />

          {isEditing ? (
            <>
              <button
                type="button"
                title="Cancel editing"
                aria-label="Cancel editing"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  handleCancelEdit();
                }}
                className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/5 hover:text-slate-200"
              >
                <X size={13} />
              </button>

              <button
                type="button"
                title="Save code changes"
                aria-label="Save code changes"
                disabled={isSaving}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleSave();
                }}
                className="flex items-center gap-1.5 rounded-md bg-violet-500/15 px-2 py-1.5 text-[10px] font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Save size={12} />
                )}
                Save
              </button>
            </>
          ) : (
            <button
              type="button"
              title="Edit source"
              aria-label="Edit source"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                handleEnterEditMode();
              }}
              className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[10px] font-semibold text-slate-400 transition hover:bg-white/5 hover:text-slate-100"
            >
              <Pencil size={12} />
              Edit
            </button>
          )}
        </div>
      </header>

      {/* Code body */}
      <div className="relative min-h-0 flex-1 overflow-auto bg-[#11151d]">
        {isEditing ? (
          <div className="flex min-h-full">
            {showLineNumbers && (
              <div
                aria-hidden="true"
                className="sticky left-0 flex shrink-0 select-none flex-col border-r border-white/[0.05] bg-[#151a23] px-2.5 py-3 text-right font-mono text-[11px] leading-[1.65] text-slate-600"
              >
                {Array.from(
                  { length: lineCount },
                  (_, index) => (
                    <span key={index}>{index + 1}</span>
                  ),
                )}
              </div>
            )}

            <textarea
              ref={textareaRef}
              value={draftSource}
              onChange={(event) =>
                setDraftSource(event.target.value)
              }
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              aria-label="Edit code source"
              className="min-h-[120px] min-w-0 flex-1 resize-none bg-transparent px-3 py-3 font-mono text-[12px] leading-[1.65] text-slate-200 outline-none selection:bg-violet-500/30"
            />
          </div>
        ) : (
          <div className="flex min-h-full">
            {showLineNumbers && (
              <div
                aria-hidden="true"
                className="sticky left-0 z-[1] flex shrink-0 select-none flex-col border-r border-white/[0.05] bg-[#151a23] px-2.5 py-3 text-right font-mono text-[11px] leading-[1.65] text-slate-600"
              >
                {Array.from(
                  { length: lineCount },
                  (_, index) => (
                    <span key={index}>{index + 1}</span>
                  ),
                )}
              </div>
            )}

            <div className="min-w-0 flex-1 overflow-x-auto">
              {highlightedHtml && !highlightError ? (
                <div
                  className="luminar-code-highlight min-h-full [&_pre]:min-h-full [&_code]:font-mono [&_code]:text-[12px]"
                  dangerouslySetInnerHTML={{
                    __html: highlightedHtml,
                  }}
                />
              ) : (
                <pre className="m-0 min-h-full overflow-x-auto bg-transparent px-3 py-3 font-mono text-[12px] leading-[1.65] text-slate-300">
                  <code>{payload.source}</code>
                </pre>
              )}

              {isHighlighting && (
                <div className="pointer-events-none absolute right-3 top-3">
                  <Loader2
                    size={12}
                    className="animate-spin text-slate-600"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Notebook outputs */}
      {outputs.length > 0 && (
        <section className="shrink-0 border-t border-white/[0.07] bg-[#151a23]">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setOutputsExpanded((current) => !current);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left transition hover:bg-white/[0.025]"
          >
            <span className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Terminal size={12} />
              Outputs
              <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[9px] text-slate-500">
                {outputs.length}
              </span>
            </span>

            {outputsExpanded ? (
              <ChevronUp size={13} className="text-slate-500" />
            ) : (
              <ChevronDown size={13} className="text-slate-500" />
            )}
          </button>

          {outputsExpanded && (
            <div className="max-h-[420px] space-y-2 overflow-auto px-3 pb-3">
              {outputs.map((output, index) => (
                <OutputItem
                  key={`${obj.id}-output-${index}`}
                  output={output}
                  index={index}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Footer */}
      <footer className="flex shrink-0 items-center justify-between gap-2 rounded-b-xl border-t border-white/[0.06] bg-[#1b212c] px-3 py-1.5">
        <span className="flex min-w-0 items-center gap-1.5 truncate text-[9px] text-slate-600">
          {payload.origin === "ipynb" ? (
            <>
              <Terminal size={10} />
              Jupyter notebook cell
            </>
          ) : payload.origin === "file" ? (
            <>
              <Code2 size={10} />
              Imported code file
            </>
          ) : (
            <>
              <Pencil size={10} />
              Manual code cell
            </>
          )}
        </span>

        <span className="shrink-0 font-mono text-[9px] text-slate-600">
          {lineCount} {lineCount === 1 ? "line" : "lines"}
        </span>
      </footer>
    </article>
  );
}

