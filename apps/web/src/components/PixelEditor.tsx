import { PLACEHOLDER_PNG_BASE64, base64ToBytes, bytesToBase64 } from "@mc-studio/bedrock";
import { Eraser, Grid2X2, PaintBucket, Pencil, Pipette, Redo2, Trash2, Undo2 } from "lucide-react";
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorDraft } from "../store/backup.js";
import { guardDraft, useEditorDraft } from "../store/editorDraft.js";
import { useProjectStore } from "../store/projectStore.js";
import { BackupButton } from "./BackupButton.js";
import { Panel } from "./Panel.js";

const tools = {
  pencil: { label: "画笔", icon: Pencil },
  erase: { label: "橡皮", icon: Eraser },
  fill: { label: "填充", icon: PaintBucket },
  sample: { label: "取色", icon: Pipette },
};
type Tool = keyof typeof tools;
const colors = [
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
type Point = { x: number; y: number };
interface Stroke {
  from: Point;
  before: ImageData;
  tool: Tool;
}
function pixels(ctx: CanvasRenderingContext2D) {
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}
function fillArea(ctx: CanvasRenderingContext2D, point: Point, color: string) {
  const image = pixels(ctx);
  const { width, height, data } = image;
  const index = point.y * width + point.x;
  const values = new Uint32Array(data.buffer);
  const old = values[index];
  const rgba = new Uint8Array([1, 3, 5, 7].map((i) => Number.parseInt(color.slice(i, i + 2), 16)));
  const next = new Uint32Array(rgba.buffer)[0]!;
  if (old === next) return;
  const stack = [index];
  while (stack.length) {
    const i = stack.pop()!;
    if (values[i] !== old) continue;
    values[i] = next;
    if (i % width > 0) stack.push(i - 1);
    if (i % width < width - 1) stack.push(i + 1);
    if (i >= width) stack.push(i - width);
    if (i < width * (height - 1)) stack.push(i + width);
  }
  ctx.putImageData(image, 0, 0);
}

interface Props {
  path?: string;
  source?: string;
  itemPath?: string;
  recovered?: Extract<EditorDraft, { kind: "texture" }>;
  shared?: number;
  onClose: () => void;
  onSaved: () => void;
}

export function PixelEditor({
  path,
  source,
  itemPath,
  shared = 0,
  recovered,
  onClose,
  onSaved,
}: Props) {
  const changeTexture = useProjectStore((s) => s.changeTexture);
  const canvas = useRef<HTMLCanvasElement>(null);
  const thumbnail = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState("#34d399");
  const [alpha, setAlpha] = useState(255);
  const [size, setSize] = useState(16);
  const [dimensions, setDimensions] = useState({ width: 16, height: 16 });
  const [ready, setReady] = useState(false);
  const [grid, setGrid] = useState(true);
  const [name, setName] = useState(
    recovered?.name ??
      (path
        ? `${path
            .split("/")
            .at(-1)
            ?.replace(/\.png$/i, "")}_copy`
        : ""),
  );
  const [copy, setCopy] = useState(recovered ? recovered.mode === "saveAs" : !path || shared > 1);
  const [checkpoint, setCheckpoint] = useState(recovered?.rgba);
  const [error, setError] = useState("");
  const [past, setPast] = useState<ImageData[]>([]);
  const [future, setFuture] = useState<ImageData[]>([]);
  const [position, setPosition] = useState<Point>();
  const blank = !source || source === PLACEHOLDER_PNG_BASE64;
  const { width, height } = dimensions;
  const rgba = color + alpha.toString(16).padStart(2, "0");
  const dirty = past.length > 0 || !!recovered || (blank && size !== 16);
  const draft = useMemo<EditorDraft | undefined>(() => {
    if (!ready || !checkpoint || (!dirty && (path || !name))) return;
    return {
      kind: "texture",
      name,
      path,
      itemPath,
      width,
      height,
      mode: copy ? "saveAs" : "update",
      rgba: checkpoint,
    };
  }, [ready, checkpoint, dirty, name, path, itemPath, width, height, copy]);
  useEditorDraft(draft, () => setCheckpoint(undefined), save);
  const capturePixels = useCallback(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const data = pixels(ctx).data;
    setCheckpoint(bytesToBase64(new Uint8Array(data.buffer, data.byteOffset, data.length)));
  }, []);
  const preview = useCallback(() => {
    const small = thumbnail.current;
    const ctx = small?.getContext("2d");
    if (!small || !ctx || !canvas.current) return;
    ctx.clearRect(0, 0, small.width, small.height);
    ctx.drawImage(canvas.current, 0, 0);
  }, []);
  useEffect(() => {
    const main = canvas.current!;
    const small = thumbnail.current!;
    function load(w: number, h: number, image?: HTMLImageElement) {
      if (w > 512 || h > 512) {
        setError("像素编辑器支持最大 512 × 512 像素的 PNG。原图已保留。");
        return;
      }
      main.width = small.width = w;
      main.height = small.height = h;
      const ctx = main.getContext("2d", { willReadFrequently: true })!;
      if (image) ctx.drawImage(image, 0, 0);
      if (recovered) {
        const data = new Uint8ClampedArray(base64ToBytes(recovered.rgba));
        ctx.putImageData(new ImageData(data, w, h), 0, 0);
      }
      capturePixels();
      setDimensions({ width: w, height: h });
      setPast([]);
      setFuture([]);
      setReady(true);
      preview();
    }
    if (recovered) {
      load(recovered.width, recovered.height);
      return;
    }
    if (blank) {
      load(size, size);
      return;
    }
    const image = new Image();
    image.onload = () => load(image.naturalWidth, image.naturalHeight, image);
    image.onerror = () => setError("无法解码这张 PNG，请重新选择。");
    image.src = "data:image/png;base64," + source;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [source, size, blank, recovered, capturePixels, preview]);

  function close() {
    guardDraft(onClose);
  }
  function remember(image: ImageData) {
    capturePixels();
    setPast((list) => [...list.slice(-29), image]);
    setFuture([]);
  }
  function travel(redo: boolean) {
    const list = redo ? future : past;
    const image = list.at(-1);
    if (!image || stroke.current) return;
    const ctx = canvas.current!.getContext("2d")!;
    const current = pixels(ctx);
    if (redo) {
      setPast([...past, current]);
      setFuture(future.slice(0, -1));
    } else {
      setFuture([...future, current]);
      setPast(past.slice(0, -1));
    }
    ctx.putImageData(image, 0, 0);
    capturePixels();
    preview();
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(
        width - 1,
        Math.max(0, Math.floor(((e.clientX - bounds.left) * width) / bounds.width)),
      ),
      y: Math.min(
        height - 1,
        Math.max(0, Math.floor(((e.clientY - bounds.top) * height) / bounds.height)),
      ),
    };
  }
  function paint(to: Point) {
    const current = stroke.current;
    if (!current) return;
    const ctx = canvas.current!.getContext("2d")!;
    const { from } = current;
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
    ctx.fillStyle = rgba;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(from.x + ((to.x - from.x) * i) / steps);
      const y = Math.round(from.y + ((to.y - from.y) * i) / steps);
      ctx.clearRect(x, y, 1, 1);
      if (current.tool !== "erase") ctx.fillRect(x, y, 1, 1);
    }
    current.from = to;
    preview();
  }
  function begin(e: PointerEvent<HTMLCanvasElement>) {
    if (!ready || !e.isPrimary || stroke.current) return;
    const pos = point(e);
    const ctx = e.currentTarget.getContext("2d")!;
    const selected = e.button === 2 ? "erase" : tool;
    if (selected === "sample") {
      const data = ctx.getImageData(pos.x, pos.y, 1, 1).data;
      setColor("#" + [...data.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join(""));
      setAlpha(data[3] ?? 255);
      setTool("pencil");
      return;
    }
    const before = pixels(ctx);
    if (selected === "fill") {
      fillArea(ctx, pos, rgba);
      remember(before);
      preview();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current = { from: pos, before, tool: selected };
    paint(pos);
  }
  function end() {
    if (!stroke.current) return;
    remember(stroke.current.before);
    stroke.current = null;
  }
  function save() {
    try {
      const png = canvas.current!.toDataURL("image/png").split(",")[1];
      changeTexture({ itemPath, path: copy ? name.trim() : path!, replace: !copy, png });
      onSaved();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  return (
    <Panel title={path ? "编辑贴图" : "新建贴图"} layout="editor" onClose={close}>
      <div
        data-pixel-editor
        className="min-h-0 flex-1 overflow-y-auto"
        onKeyDown={(e) => {
          if (
            (e.metaKey || e.ctrlKey) &&
            !(e.target instanceof HTMLInputElement) &&
            ["z", "y"].includes(e.key.toLowerCase())
          ) {
            e.preventDefault();
            travel(e.shiftKey || e.key.toLowerCase() === "y");
          }
        }}
      >
        <div className="grid min-h-full md:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col bg-zinc-950">
            <div className="flex flex-wrap items-center justify-center gap-1 border-b border-ink/8 p-2">
              {(Object.keys(tools) as Tool[]).map((id) => {
                const { icon: Icon, label } = tools[id];
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={tool === id}
                    className="action gap-1 px-2 text-xs"
                    onClick={() => setTool(id)}
                  >
                    <Icon size={16} />
                    <span className="hidden lg:inline">{label}</span>
                  </button>
                );
              })}
              <span className="mx-1 h-5 w-px bg-zinc-700" />
              <button
                className="action px-2"
                type="button"
                title="像素网格"
                aria-label="像素网格"
                aria-pressed={grid}
                onClick={() => setGrid(!grid)}
              >
                <Grid2X2 size={16} />
              </button>
              <button
                className="action px-2 disabled:opacity-30"
                type="button"
                aria-label="撤销笔画"
                title="撤销笔画"
                disabled={!past.length}
                onClick={() => travel(false)}
              >
                <Undo2 size={16} />
              </button>
              <button
                className="action px-2 disabled:opacity-30"
                type="button"
                aria-label="重做笔画"
                title="重做笔画"
                disabled={!future.length}
                onClick={() => travel(true)}
              >
                <Redo2 size={16} />
              </button>
              <button
                className="action danger px-2"
                type="button"
                title="清空画布"
                aria-label="清空画布"
                disabled={!ready}
                onClick={() => {
                  const ctx = canvas.current!.getContext("2d")!;
                  const before = pixels(ctx);
                  ctx.clearRect(0, 0, width, height);
                  remember(before);
                  preview();
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="grid flex-1 place-items-center p-4">
              <div
                className="alpha-board relative ring-1 ring-zinc-700"
                style={{
                  aspectRatio: width + "/" + height,
                  width: "100%",
                  maxWidth:
                    "min(" +
                    580 * Math.min(1, width / height) +
                    "px," +
                    (58 * width) / height +
                    "dvh)",
                }}
              >
                <canvas
                  ref={canvas}
                  tabIndex={0}
                  aria-label="像素画布"
                  className="block size-full touch-none select-none [image-rendering:pixelated] cursor-crosshair"
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={begin}
                  onPointerMove={(e) => {
                    if (e.isPrimary) {
                      const pos = point(e);
                      setPosition(pos);
                      paint(pos);
                    }
                  }}
                  onPointerLeave={() => setPosition(undefined)}
                  onLostPointerCapture={end}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
                {grid && Math.max(width, height) <= 64 && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage:
                        "linear-gradient(to right,#ffffff20 1px,transparent 1px),linear-gradient(to bottom,#ffffff20 1px,transparent 1px)",
                      backgroundSize: 100 / width + "% " + 100 / height + "%",
                    }}
                  />
                )}
              </div>
            </div>
            <div className="flex items-center justify-between px-4 pb-3 text-xs text-zinc-400">
              <span className="flex items-center gap-2">
                <span
                  className="size-4 rounded border border-ink/20"
                  style={{ backgroundColor: rgba }}
                />
                {tools[tool].label}
              </span>
              {position && (
                <span>
                  X {position.x} · Y {position.y}
                </span>
              )}
              <span>
                {width} × {height} px
              </span>
            </div>
          </div>
          <div className="space-y-5 border-ink/8 p-4 md:border-l">
            <div className="flex items-center gap-3">
              <div className="alpha-board grid size-20 shrink-0 place-items-center rounded-lg">
                <canvas
                  ref={thumbnail}
                  className="max-h-full max-w-full [image-rendering:pixelated]"
                  style={{
                    width: width >= height ? "100%" : "auto",
                    height: height > width ? "100%" : "auto",
                  }}
                />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="mb-1 text-xs text-zinc-400">实时预览</h3>
                {blank && !recovered ? (
                  <select
                    className="control w-full"
                    aria-label="画布尺寸"
                    value={size}
                    onChange={(e) => {
                      if (!dirty || window.confirm("更改尺寸会清空当前画布，继续吗？"))
                        setSize(Number(e.target.value));
                    }}
                  >
                    {[16, 32, 64, 128].map((n) => (
                      <option key={n} value={n}>
                        {n} × {n}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="break-all text-xs">
                    {path?.split("/").at(-1) ?? `${width} × ${height} px`}
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  aria-label="自定义颜色"
                  className="size-10 cursor-pointer rounded-lg bg-transparent"
                  type="color"
                  value={color}
                  onChange={(e) => {
                    setColor(e.target.value);
                    if (!alpha) setAlpha(255);
                    if (tool !== "fill") setTool("pencil");
                  }}
                />
                <code className="text-xs uppercase">{color}</code>
                <span className="ml-auto text-xs text-zinc-400">
                  不透明度 {Math.round((alpha / 255) * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="不透明度"
                className="block w-full accent-emerald-400"
                min="0"
                max="255"
                value={alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
              />
              <div className="grid grid-cols-6 gap-2 [@media(pointer:coarse)]:grid-cols-4 max-[360px]:grid-cols-4">
                {colors.map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-label={value}
                    aria-pressed={color === value}
                    className="aspect-square rounded-md aria-pressed:ring-2 aria-pressed:ring-ink aria-pressed:ring-offset-2 aria-pressed:ring-offset-zinc-900"
                    style={{ backgroundColor: value }}
                    onClick={() => {
                      setColor(value);
                      if (!alpha) setAlpha(255);
                      if (tool !== "fill") setTool("pencil");
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-3 border-t border-ink/8 pt-4">
              {path && (
                <div className="flex rounded-lg bg-zinc-950 p-1">
                  <button
                    className="action flex-1 px-1 text-xs"
                    type="button"
                    aria-pressed={!copy}
                    onClick={() => setCopy(false)}
                  >
                    更新原图
                  </button>
                  <button
                    className="action flex-1 px-1 text-xs"
                    type="button"
                    aria-pressed={copy}
                    onClick={() => setCopy(true)}
                  >
                    另存新图
                  </button>
                </div>
              )}
              {copy ? (
                <label className="grid gap-2 text-xs text-zinc-400">
                  贴图文件名
                  <input
                    className="control w-full"
                    autoCapitalize="off"
                    spellCheck={false}
                    aria-label="贴图名称"
                    placeholder="ruby_sword"
                    value={name}
                    onChange={(e) => {
                      setError("");
                      setName(e.target.value);
                    }}
                  />
                  <span className="break-all">RP/textures/items/{name || "…"}.png</span>
                </label>
              ) : (
                <p className="break-all text-xs leading-5 text-amber-200">
                  将更新 {path}，所有引用都会同步变化。已识别 {shared} 件物品使用此图。
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink/8 p-3">
        {error && (
          <p role="alert" className="mr-auto text-sm text-red-300">
            {error}
          </p>
        )}
        {draft && <BackupButton />}
        <button type="button" className="action" onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="action primary"
          disabled={!ready || (copy ? !name.trim() : !dirty)}
          onClick={save}
        >
          {copy ? (itemPath ? "保存并使用" : "保存新图") : "更新原图"}
        </button>
      </div>
    </Panel>
  );
}
