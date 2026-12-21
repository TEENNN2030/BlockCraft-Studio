import {
  PLACEHOLDER_PNG_BASE64,
  VirtualFileSystem,
  listItemsUsingTexture,
} from "@mc-studio/bedrock";
import {
  Eraser,
  Grid2X2,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { PixelCanvas } from "./texture-editor/PixelCanvas.js";
import { PixelPreview } from "./texture-editor/PixelPreview.js";
import {
  DEFAULT_TEXTURE_SIZE,
  MAX_TEXTURE_DIMENSION,
  type PixelBuffer,
  TEXTURE_SIZE_OPTIONS,
  clonePixelBuffer,
  createPixelBuffer,
  isPixelBufferEmpty,
  normalizeHexColor,
  pixelBuffersEqual,
  resizePixelBuffer,
  rgbToHex,
  toRgba,
} from "./texture-editor/pixelBuffer.js";
import { decodePngBase64, encodePngBase64 } from "./texture-editor/pngCodec.js";
import { TOOL_LABELS, type ToolId } from "./texture-editor/tools.js";

const PALETTE = [
  "#ffffff",
  "#cbd5e1",
  "#8291a7",
  "#475569",
  "#242635",
  "#09090b",
  "#fda4af",
  "#ef4444",
  "#a81936",
  "#fdba74",
  "#f97316",
  "#92400e",
  "#fde68a",
  "#facc15",
  "#a3e635",
  "#34d399",
  "#059669",
  "#14532d",
  "#67e8f9",
  "#38bdf8",
  "#2563eb",
  "#4338ca",
  "#a78bfa",
  "#f472b6",
];

const TOOL_BUTTONS: Array<{ id: ToolId; short: string; icon: typeof Pencil }> = [
  { id: "pencil", short: "画笔", icon: Pencil },
  { id: "erase", short: "橡皮擦", icon: Eraser },
  { id: "fill", short: "填充", icon: PaintBucket },
  { id: "sample", short: "取色器", icon: Pipette },
];

type ConfirmState =
  | { kind: "resize"; width: number; height: number }
  | { kind: "discard" }
  | null;

interface Props {
  path?: string;
  source?: string;
  itemPath?: string;
  shared?: number;
  initialWidth?: number;
  initialHeight?: number;
  initialMode?: "update" | "saveAs";
  onClose: () => void;
  onSaved: () => void;
}

function rgbaCss(rgba: { r: number; g: number; b: number; a: number }): string {
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${(rgba.a / 255).toFixed(3)})`;
}

function sanitizeTextureBase(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "texture";
}

function suggestCopyName(path: string, files: Record<string, unknown>): string {
  const base = sanitizeTextureBase((path.split("/").pop() ?? "texture").replace(/\.png$/i, ""));
  let candidate = `${base}_copy`;
  let index = 2;
  while (Object.hasOwn(files, `RP/textures/items/${candidate}.png`)) {
    candidate = `${base}_copy_${index}`;
    index += 1;
  }
  return candidate;
}

function validDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_TEXTURE_DIMENSION;
}

export function PixelEditor({
  path,
  source,
  itemPath,
  shared = 0,
  initialWidth,
  initialHeight,
  initialMode,
  onClose,
  onSaved,
}: Props) {
  const snapshot = useProjectStore((s) => s.snapshot);
  const changeTexture = useProjectStore((s) => s.changeTexture);
  const updateTexture = useProjectStore((s) => s.updateTexture);
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const sharedItems = useMemo(
    () => (path ? listItemsUsingTexture(vfs, path) : []),
    [vfs, path],
  );
  const sharedCount = path ? Math.max(shared, sharedItems.length) : 0;

  const bufferRef = useRef<PixelBuffer>(createPixelBuffer(DEFAULT_TEXTURE_SIZE, DEFAULT_TEXTURE_SIZE));
  const savedBufferRef = useRef<PixelBuffer>(
    createPixelBuffer(DEFAULT_TEXTURE_SIZE, DEFAULT_TEXTURE_SIZE),
  );
  const pastRef = useRef<PixelBuffer[]>([]);
  const futureRef = useRef<PixelBuffer[]>([]);

  const [dims, setDims] = useState({ width: DEFAULT_TEXTURE_SIZE, height: DEFAULT_TEXTURE_SIZE });
  const [version, setVersion] = useState(0);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [wasPlaceholder, setWasPlaceholder] = useState(false);
  const [tool, setTool] = useState<ToolId>("pencil");
  const [grid, setGrid] = useState(true);
  const [color, setColor] = useState("#34d399");
  const [alpha, setAlpha] = useState(255);
  const [hexInput, setHexInput] = useState("#34D399");
  const [mode, setMode] = useState<"update" | "saveAs">(
    path ? (initialMode ?? (shared > 1 ? "saveAs" : "update")) : "saveAs",
  );
  const [name, setName] = useState(() =>
    path ? suggestCopyName(path, useProjectStore.getState().snapshot.files) : "",
  );
  const [sizeWidth, setSizeWidth] = useState("16");
  const [sizeHeight, setSizeHeight] = useState("16");
  const [sizeError, setSizeError] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [busy, setBusy] = useState(false);

  const rgba = useMemo(() => toRgba(color, alpha), [color, alpha]);
  const hexValid = normalizeHexColor(hexInput) !== undefined;
  const trimmedName = name.trim();
  const targetPath = `RP/textures/items/${trimmedName}.png`;
  const displayTargetPath = trimmedName ? targetPath : "RP/textures/items/…";
  const needsName = !path || mode === "saveAs";

  const nameError = useMemo(() => {
    if (!needsName || !trimmedName) return "";
    if (!/^[a-z0-9_-]+$/.test(trimmedName)) {
      return "贴图名只能包含小写字母、数字、下划线或短横线。";
    }
    if (Object.hasOwn(snapshot.files, targetPath)) {
      return "已有同名贴图，请改名，或在贴图库中打开该贴图编辑。";
    }
    return "";
  }, [needsName, trimmedName, snapshot.files, targetPath]);

  const canSave =
    ready &&
    !busy &&
    (path && mode === "update"
      ? dirty
      : Boolean(trimmedName) && !nameError);

  const syncHistory = useCallback(() => {
    setHistory({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const initBuffer = useCallback(
    (buffer: PixelBuffer, placeholder: boolean) => {
      bufferRef.current = buffer;
      savedBufferRef.current = clonePixelBuffer(buffer);
      pastRef.current = [];
      futureRef.current = [];
      setDims({ width: buffer.width, height: buffer.height });
      setHistory({ canUndo: false, canRedo: false });
      setDirty(false);
      setWasPlaceholder(placeholder);
      setError("");
      setLoadError("");
      setReady(true);
      setVersion((value) => value + 1);
    },
    [],
  );

  // Load the source PNG (or a blank canvas for new textures / placeholder images).
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setReady(false);
      setLoadError("");
      const blankWidth = validDimension(initialWidth ?? 0) ? (initialWidth as number) : DEFAULT_TEXTURE_SIZE;
      const blankHeight = validDimension(initialHeight ?? 0) ? (initialHeight as number) : DEFAULT_TEXTURE_SIZE;
      if (!source || source === PLACEHOLDER_PNG_BASE64) {
        initBuffer(createPixelBuffer(blankWidth, blankHeight), source === PLACEHOLDER_PNG_BASE64);
        return;
      }
      try {
        const decoded = await decodePngBase64(source);
        if (cancelled) return;
        if (
          decoded.width > MAX_TEXTURE_DIMENSION ||
          decoded.height > MAX_TEXTURE_DIMENSION
        ) {
          setLoadError(
            `贴图尺寸为 ${decoded.width} × ${decoded.height} px，超过编辑器上限 ${MAX_TEXTURE_DIMENSION} × ${MAX_TEXTURE_DIMENSION} px，原图已保留，未加载到画布。`,
          );
          return;
        }
        initBuffer(decoded, false);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "无法解码这张 PNG，请重新选择。");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [source, initialWidth, initialHeight, initBuffer]);

  useEffect(() => {
    setSizeWidth(String(dims.width));
    setSizeHeight(String(dims.height));
  }, [dims.width, dims.height]);

  useEffect(() => {
    setHexInput(color.toUpperCase());
  }, [color]);

  const refreshDirty = useCallback(() => {
    setDirty(!pixelBuffersEqual(savedBufferRef.current, bufferRef.current));
  }, []);

  const commit = useCallback(
    (before: PixelBuffer) => {
      const current = bufferRef.current;
      if (pixelBuffersEqual(before, current)) return;
      pastRef.current = [...pastRef.current.slice(-49), before];
      futureRef.current = [];
      syncHistory();
      refreshDirty();
      setVersion((value) => value + 1);
    },
    [refreshDirty, syncHistory],
  );

  const travel = useCallback(
    (redo: boolean) => {
      const from = redo ? futureRef.current : pastRef.current;
      const target = from.at(-1);
      if (!target) return;
      const currentClone = clonePixelBuffer(bufferRef.current);
      if (redo) {
        pastRef.current = [...pastRef.current.slice(-49), currentClone];
        futureRef.current = futureRef.current.slice(0, -1);
      } else {
        futureRef.current = [...futureRef.current.slice(-49), currentClone];
        pastRef.current = pastRef.current.slice(0, -1);
      }
      bufferRef.current = clonePixelBuffer(target);
      setDims({ width: target.width, height: target.height });
      syncHistory();
      refreshDirty();
      setVersion((value) => value + 1);
    },
    [refreshDirty, syncHistory],
  );

  // Undo / redo shortcuts inside the editor.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable=true]")
      ) {
        return;
      }
      if (confirm || busy) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === "y" || event.shiftKey) travel(true);
      else travel(false);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [travel, confirm, busy]);

  const handleChange = useCallback(() => {
    setVersion((value) => value + 1);
  }, []);

  const handleSample = useCallback((sampled: { r: number; g: number; b: number; a: number }) => {
    setColor(rgbToHex(sampled.r, sampled.g, sampled.b));
    setAlpha(sampled.a);
    setTool("pencil");
  }, []);

  function selectColor(value: string) {
    setColor(value);
    if (alpha === 0) setAlpha(255);
  }

  function applyHex(value: string) {
    setHexInput(value);
    const normalized = normalizeHexColor(value);
    if (normalized) {
      setColor(normalized);
      if (alpha === 0) setAlpha(255);
    }
  }

  function clearCanvas() {
    if (isPixelBufferEmpty(bufferRef.current)) return;
    const before = clonePixelBuffer(bufferRef.current);
    bufferRef.current.data.fill(0);
    commit(before);
  }

  function requestResize() {
    const nextWidth = Number.parseInt(sizeWidth, 10);
    const nextHeight = Number.parseInt(sizeHeight, 10);
    if (!validDimension(nextWidth) || !validDimension(nextHeight)) {
      setSizeError(`宽高需为 1–${MAX_TEXTURE_DIMENSION} 之间的整数。`);
      return;
    }
    setSizeError("");
    if (nextWidth === dims.width && nextHeight === dims.height) return;
    setConfirm({ kind: "resize", width: nextWidth, height: nextHeight });
  }

  function applyResize(nextWidth: number, nextHeight: number) {
    const before = clonePixelBuffer(bufferRef.current);
    bufferRef.current = resizePixelBuffer(bufferRef.current, nextWidth, nextHeight);
    setDims({ width: nextWidth, height: nextHeight });
    setConfirm(null);
    commit(before);
  }

  function requestClose() {
    if (dirty) setConfirm({ kind: "discard" });
    else onClose();
  }

  async function save() {
    if (!canSave || busy) return;
    setBusy(true);
    setError("");
    try {
      const png = await encodePngBase64(bufferRef.current);
      if (!path) {
        changeTexture({ itemPath, path: trimmedName, png });
      } else if (mode === "update") {
        updateTexture(path, png);
      } else if (itemPath) {
        changeTexture({ itemPath, path: trimmedName, png });
      } else {
        changeTexture({ path: trimmedName, png });
      }
      savedBufferRef.current = clonePixelBuffer(bufferRef.current);
      setDirty(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const statusText = busy
    ? "保存中…"
    : dirty
      ? "有未保存的更改"
      : path
        ? wasPlaceholder
          ? "默认占位图"
          : "已保存"
        : "新贴图 · 未保存";
  const statusTone = dirty
    ? "text-amber-300"
    : path && !wasPlaceholder
      ? "text-emerald-300"
      : "text-zinc-400";
  const fileName = path ? (path.split("/").pop() ?? path) : trimmedName || "新贴图";
  const saveLabel = !path
    ? itemPath
      ? "保存并使用"
      : "保存新贴图"
    : mode === "update"
      ? "保存（更新原图）"
      : itemPath
        ? "保存（绑定到物品）"
        : "保存（另存为新图）";

  return (
    <Panel title={path ? "编辑贴图" : "新建贴图"} layout="editor" dataPixelEditor onClose={requestClose}>
      <div
        data-pixel-editor
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden outline-none"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          {/* Left tool rail (horizontal on narrow screens) */}
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-900 p-1.5 md:w-16 md:flex-col md:gap-2 md:overflow-visible md:border-r md:border-b-0 md:py-3">
            {TOOL_BUTTONS.map(({ id, short, icon: Icon }) => (
              <button
                key={id}
                type="button"
                title={TOOL_LABELS[id]}
                aria-label={TOOL_LABELS[id]}
                aria-pressed={tool === id}
                className="action min-h-10 w-10 shrink-0 flex-col gap-0.5 px-0 py-1 text-[10px] md:w-full"
                onClick={() => setTool(id)}
              >
                <Icon size={18} />
                <span className="hidden md:block">{short}</span>
              </button>
            ))}
            <span className="mx-1 h-6 w-px shrink-0 bg-zinc-700 md:mx-0 md:my-1 md:h-px md:w-8" />
            <button
              type="button"
              title="像素网格"
              aria-label="像素网格"
              aria-pressed={grid}
              className="action min-h-10 w-10 shrink-0 flex-col gap-0.5 px-0 py-1 text-[10px] md:w-full"
              onClick={() => setGrid((value) => !value)}
            >
              <Grid2X2 size={18} />
              <span className="hidden md:block">网格</span>
            </button>
            <span className="mx-1 h-6 w-px shrink-0 bg-zinc-700 md:mx-0 md:my-1 md:h-px md:w-8" />
            <button
              type="button"
              title="撤销笔画 (Ctrl+Z)"
              aria-label="撤销笔画"
              disabled={!history.canUndo}
              className="action min-h-10 w-10 shrink-0 flex-col gap-0.5 px-0 py-1 text-[10px] disabled:opacity-30 md:w-full"
              onClick={() => travel(false)}
            >
              <Undo2 size={18} />
              <span className="hidden md:block">撤销</span>
            </button>
            <button
              type="button"
              title="重做笔画 (Ctrl+Y)"
              aria-label="重做笔画"
              disabled={!history.canRedo}
              className="action min-h-10 w-10 shrink-0 flex-col gap-0.5 px-0 py-1 text-[10px] disabled:opacity-30 md:w-full"
              onClick={() => travel(true)}
            >
              <Redo2 size={18} />
              <span className="hidden md:block">重做</span>
            </button>
            <span className="mx-1 h-6 w-px shrink-0 bg-zinc-700 md:mx-0 md:my-1 md:h-px md:w-8" />
            <button
              type="button"
              title="清空画布"
              aria-label="清空画布"
              disabled={!ready || isPixelBufferEmpty(bufferRef.current)}
              className="action danger min-h-10 w-10 shrink-0 flex-col gap-0.5 px-0 py-1 text-[10px] disabled:opacity-30 md:w-full"
              onClick={clearCanvas}
            >
              <Trash2 size={18} />
              <span className="hidden md:block">清空</span>
            </button>
          </div>

          {/* Canvas workspace */}
          <div className="flex h-[50dvh] min-h-[240px] shrink-0 flex-col bg-zinc-950 md:h-auto md:min-h-0 md:flex-1">
            {loadError ? (
              <div
                role="alert"
                className="m-4 rounded-lg border border-red-500/40 bg-red-950/40 p-4 text-sm text-red-200"
              >
                {loadError}
              </div>
            ) : ready ? (
              <PixelCanvas
                bufferRef={bufferRef}
                width={dims.width}
                height={dims.height}
                version={version}
                tool={tool}
                color={rgba}
                grid={grid}
                onSample={handleSample}
                onChange={handleChange}
                onCommit={commit}
              />
            ) : (
              <div className="grid flex-1 place-items-center text-sm text-zinc-400">正在载入画布…</div>
            )}
          </div>

          {/* Right properties / color panel */}
          <aside className="flex w-full shrink-0 flex-col gap-4 border-t border-zinc-800 bg-zinc-900 p-4 md:w-72 md:overflow-y-auto md:border-t-0 md:border-l lg:w-80">
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-zinc-300">贴图信息</h3>
                <span className={`text-[11px] ${statusTone}`} data-save-status>
                  {statusText}
                </span>
              </div>
              <p className="truncate text-sm font-medium text-zinc-100" title={path ?? fileName}>
                {fileName}
              </p>
              <p className="break-all text-[11px] leading-4 text-zinc-500">
                {path ?? displayTargetPath}
              </p>
              <p className="text-[11px] text-zinc-400">
                尺寸 <span className="tabular-nums">{dims.width} × {dims.height}</span> px
              </p>
              {wasPlaceholder && (
                <p className="rounded-md bg-amber-400/10 p-2 text-[11px] leading-5 text-amber-200">
                  当前是默认占位图。画布已从空白 {dims.width} × {dims.height} px 开始，保存后会替换占位图。
                </p>
              )}
              {path && sharedCount > 0 && (
                <div className="rounded-md bg-zinc-950/70 p-2 text-[11px] leading-5">
                  <span className="block text-zinc-300">{sharedCount} 件物品引用此贴图</span>
                  <span className="block break-all text-zinc-500">
                    {sharedItems.map((item) => item.identifier).join("、") || "（引用信息加载中）"}
                  </span>
                </div>
              )}
            </section>

            <section className="border-t border-zinc-800 pt-4">
              <PixelPreview
                bufferRef={bufferRef}
                width={dims.width}
                height={dims.height}
                version={version}
              />
            </section>

            <section className="space-y-3 border-t border-zinc-800 pt-4">
              <h3 className="text-xs font-medium text-zinc-300">颜色</h3>
              <div className="flex items-center gap-2.5">
                <div
                  className="alpha-board grid size-11 shrink-0 place-items-center rounded-lg border border-zinc-700"
                  title="当前颜色预览"
                >
                  <span
                    aria-label="当前颜色预览"
                    className="size-full rounded-[6px]"
                    style={{ backgroundColor: rgbaCss(rgba) }}
                  />
                </div>
                <input
                  type="color"
                  aria-label="颜色选择器"
                  className="size-11 shrink-0 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-950 p-1"
                  value={color}
                  onChange={(event) => selectColor(event.target.value)}
                />
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="block text-[11px] text-zinc-500">HEX</span>
                  <input
                    aria-label="HEX 颜色"
                    className="control w-full font-mono uppercase"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={hexInput}
                    onChange={(event) => applyHex(event.target.value)}
                    onBlur={() => {
                      if (!hexValid) setHexInput(color.toUpperCase());
                    }}
                  />
                </label>
              </div>
              {!hexValid && (
                <p className="text-[11px] text-red-300">请输入 #RGB 或 #RRGGBB 格式的颜色。</p>
              )}
              <label className="block space-y-1.5">
                <span className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>不透明度</span>
                  <span className="tabular-nums">
                    {Math.round((alpha / 255) * 100)}% · A {alpha}
                  </span>
                </span>
                <input
                  type="range"
                  aria-label="不透明度"
                  min={0}
                  max={255}
                  value={alpha}
                  className="block w-full accent-emerald-400"
                  onChange={(event) => setAlpha(Number(event.target.value))}
                />
              </label>
              <div>
                <span className="mb-2 block text-[11px] text-zinc-500">常用调色板</span>
                <div className="grid grid-cols-8 gap-1.5">
                  {PALETTE.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-label={value}
                      title={value}
                      aria-pressed={color === value}
                      className="aspect-square rounded-md border border-white/10 aria-pressed:ring-2 aria-pressed:ring-white aria-pressed:ring-offset-2 aria-pressed:ring-offset-zinc-900"
                      style={{ backgroundColor: value }}
                      onClick={() => selectColor(value)}
                    />
                  ))}
                </div>
              </div>
            </section>

            <section className="space-y-2 border-t border-zinc-800 pt-4">
              <h3 className="text-xs font-medium text-zinc-300">画布尺寸</h3>
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="block text-[11px] text-zinc-500">宽 (px)</span>
                  <input
                    type="number"
                    aria-label="画布宽度"
                    min={1}
                    max={MAX_TEXTURE_DIMENSION}
                    className="control w-full"
                    value={sizeWidth}
                    onChange={(event) => {
                      setSizeError("");
                      setSizeWidth(event.target.value);
                    }}
                  />
                </label>
                <span className="pb-2.5 text-zinc-500">×</span>
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="block text-[11px] text-zinc-500">高 (px)</span>
                  <input
                    type="number"
                    aria-label="画布高度"
                    min={1}
                    max={MAX_TEXTURE_DIMENSION}
                    className="control w-full"
                    value={sizeHeight}
                    onChange={(event) => {
                      setSizeError("");
                      setSizeHeight(event.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEXTURE_SIZE_OPTIONS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-label={`预设尺寸 ${size} × ${size}`}
                    className="action min-h-8 px-2 text-[11px]"
                    onClick={() => {
                      setSizeError("");
                      setSizeWidth(String(size));
                      setSizeHeight(String(size));
                    }}
                  >
                    {size}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="action w-full border border-zinc-700 text-xs"
                disabled={!ready}
                onClick={requestResize}
              >
                应用尺寸
              </button>
              {sizeError && <p className="text-[11px] text-red-300">{sizeError}</p>}
              <p className="text-[11px] leading-5 text-zinc-500">
                支持 1–{MAX_TEXTURE_DIMENSION} px。修改尺寸前会明确提示像素数据如何保留或裁剪。
              </p>
            </section>

            <section className="space-y-3 border-t border-zinc-800 pt-4">
              <h3 className="text-xs font-medium text-zinc-300">保存</h3>
              {path && (
                <div className="flex rounded-lg bg-zinc-950 p-1">
                  <button
                    type="button"
                    className="action flex-1 px-1 text-xs"
                    aria-pressed={mode === "update"}
                    onClick={() => {
                      setMode("update");
                      setError("");
                    }}
                  >
                    更新原图
                  </button>
                  <button
                    type="button"
                    className="action flex-1 px-1 text-xs"
                    aria-pressed={mode === "saveAs"}
                    onClick={() => {
                      setMode("saveAs");
                      setError("");
                    }}
                  >
                    另存为新图
                  </button>
                </div>
              )}
              {path && mode === "update" && (
                <p
                  className={
                    sharedCount > 1
                      ? "rounded-md bg-amber-400/10 p-2 text-[11px] leading-5 text-amber-200 [overflow-wrap:anywhere]"
                      : "text-[11px] leading-5 text-zinc-400 [overflow-wrap:anywhere]"
                  }
                >
                  将覆盖 {path}。
                  {sharedCount > 1
                    ? ` 此贴图被 ${sharedCount} 件物品共享（${sharedItems.map((item) => item.identifier).join("、")}），保存后这些物品都会同步变化。`
                    : " 引用该贴图的物品会同步更新。"}
                </p>
              )}
              {needsName && (
                <label className="block space-y-1.5">
                  <span className="text-[11px] text-zinc-400">贴图名称</span>
                  <input
                    aria-label="贴图名称"
                    className="control w-full"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="例如 ruby_sword"
                    value={name}
                    onChange={(event) => {
                      setError("");
                      setName(event.target.value);
                    }}
                  />
                  <span className="block break-all text-[11px] text-zinc-500">
                    {displayTargetPath}
                  </span>
                  {nameError && <span className="block text-[11px] text-red-300">{nameError}</span>}
                </label>
              )}
              {path && mode === "saveAs" && (
                <p className="text-[11px] leading-5 text-zinc-400">
                  将创建新文件，不会修改原贴图 {fileName}；其他使用原贴图的物品不受影响。
                </p>
              )}
              {path && mode === "saveAs" && itemPath && (
                <p className="text-[11px] leading-5 text-amber-200">
                  保存后会把当前物品的贴图切换到新文件。
                </p>
              )}
              {!path && itemPath && (
                <p className="text-[11px] leading-5 text-zinc-400">
                  保存后会自动绑定到当前物品，并维护 item_texture.json 中的图标条目。
                </p>
              )}
            </section>
          </aside>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-900 px-3 py-2">
          {error && (
            <p role="alert" className="mr-auto text-xs text-red-300 [overflow-wrap:anywhere]">
              {error}
            </p>
          )}
          <button type="button" className="action" onClick={requestClose}>
            取消
          </button>
          <button
            type="button"
            className="action primary"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {busy ? "保存中…" : saveLabel}
          </button>
        </div>

        {confirm && (
          <ConfirmOverlay onBackdrop={() => setConfirm(null)}>
            {confirm.kind === "resize" ? (
              <ResizeConfirm
                from={{ width: dims.width, height: dims.height }}
                to={{ width: confirm.width, height: confirm.height }}
                onCancel={() => setConfirm(null)}
                onConfirm={() => applyResize(confirm.width, confirm.height)}
              />
            ) : (
              <DiscardConfirm
                onCancel={() => setConfirm(null)}
                onConfirm={() => {
                  setConfirm(null);
                  onClose();
                }}
              />
            )}
          </ConfirmOverlay>
        )}
      </div>
    </Panel>
  );
}

function ConfirmOverlay({
  children,
  onBackdrop,
}: {
  children: ReactNode;
  onBackdrop: () => void;
}) {
  return (
    <div
      className="absolute inset-0 z-20 grid place-items-center bg-black/65 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onBackdrop();
      }}
    >
      {children}
    </div>
  );
}

function ResizeConfirm({
  from,
  to,
  onCancel,
  onConfirm,
}: {
  from: { width: number; height: number };
  to: { width: number; height: number };
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const shrinking = to.width < from.width || to.height < from.height;
  const growing = to.width > from.width || to.height > from.height;
  return (
    <dialog
      open
      aria-modal="true"
      aria-label="更改画布尺寸"
      className="fixed inset-0 m-auto h-fit w-full max-w-sm space-y-3 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 text-zinc-100 shadow-2xl"
    >
      <h3 className="font-semibold text-zinc-100">更改画布尺寸？</h3>
      <p className="text-sm leading-6 text-zinc-300">
        将从 <span className="tabular-nums">{from.width} × {from.height}</span> px 改为{" "}
        <span className="tabular-nums">{to.width} × {to.height}</span> px。
      </p>
      <ul className="list-disc space-y-1 rounded-lg bg-zinc-950/70 p-3 pl-7 text-xs leading-5 text-zinc-300">
        {shrinking && (
          <li>新尺寸更小：超出新边界的像素会被裁剪并丢失原始像素数据（可通过撤销恢复本次操作）。</li>
        )}
        {growing && <li>新尺寸更大：原有像素保留在左上角，新增区域填充为透明。</li>}
        <li>画布会立即按新尺寸重绘，不会静默覆盖原贴图文件；只有保存时才会写入项目。</li>
      </ul>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className="action" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="action primary" onClick={onConfirm}>
          确认更改尺寸
        </button>
      </div>
    </dialog>
  );
}

function DiscardConfirm({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <dialog
      open
      aria-modal="true"
      aria-label="放弃未保存的更改"
      className="fixed inset-0 m-auto h-fit w-full max-w-sm space-y-3 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 text-zinc-100 shadow-2xl"
    >
      <h3 className="flex items-center gap-2 font-semibold text-zinc-100">
        <X size={16} className="text-amber-300" />
        放弃未保存的更改？
      </h3>
      <p className="text-sm leading-6 text-zinc-300">
        画布上有尚未保存的绘制内容，关闭后这些更改会丢失。项目中的原贴图文件不会被修改。
      </p>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className="action" onClick={onCancel}>
          继续编辑
        </button>
        <button type="button" className="action danger border border-red-500/40" onClick={onConfirm}>
          放弃更改
        </button>
      </div>
    </dialog>
  );
}
