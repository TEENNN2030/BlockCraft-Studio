import { textureUsers } from "@mc-studio/bedrock";
import {
  PLACEHOLDER_PNG_BASE64,
  VirtualFileSystem,
  listRegisteredItems,
  listTextures,
} from "@mc-studio/bedrock";
import { Check, ImageIcon, Images, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { PngInput } from "./PngInput.js";
import { PixelEditor } from "./PixelEditor.js";

function Thumbnail({ data }: { data?: string }) {
  return (
    <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-zinc-800 p-1.5">
      {data && data !== PLACEHOLDER_PNG_BASE64 ? (
        <img
          alt=""
          className="size-full object-contain [image-rendering:pixelated]"
          src={"data:image/png;base64," + data}
        />
      ) : (
        <ImageIcon size={20} className="text-zinc-500" />
      )}
    </span>
  );
}

export function TextureButton({ itemPath, onSaved }: { itemPath?: string; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const snapshot = useProjectStore((s) => s.snapshot);
  const selectedPath = useProjectStore((s) => s.selectedPath);
  const item = useMemo(
    () =>
      itemPath
        ? listRegisteredItems(VirtualFileSystem.fromSnapshot(snapshot), itemPath)[0]
        : undefined,
    [itemPath, snapshot],
  );
  return (
    <>
      <button
        type="button"
        className={
          itemPath
            ? "mb-4 flex w-full items-center gap-3 rounded-xl border border-ink/8 bg-zinc-950/50 p-2 text-left hover:border-emerald-500"
            : "action text-emerald-300"
        }
        onClick={() => setOpen(true)}
      >
        {itemPath ? (
          <>
            <Thumbnail data={item?.iconBase64} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-emerald-300">绘制或更换贴图</span>
              <span className="block truncate text-xs text-zinc-400" title={item?.texturePath}>
                {item?.iconBase64 === PLACEHOLDER_PNG_BASE64
                  ? "默认占位图"
                  : (item?.texturePath?.split("/").pop() ?? "未绑定贴图")}
              </span>
            </span>
          </>
        ) : (
          <>
            <Images size={17} />
            贴图管理
          </>
        )}
      </button>
      {open && (
        <TexturePanel
          itemPath={itemPath}
          initialPath={itemPath ? item?.texturePath : (selectedPath ?? undefined)}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved?.();
          }}
        />
      )}
    </>
  );
}

export function TexturePanel({
  itemPath,
  initialUpload,
  initialPath,
  onClose,
  onSaved,
}: {
  itemPath?: string;
  initialUpload?: boolean;
  initialPath?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { snapshot, changeTexture, references } = useProjectStore();
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const textures = useMemo(() => listTextures(vfs), [vfs]);
  const [path, setPath] = useState(
    initialPath && textures.includes(initialPath) ? initialPath : "",
  );
  const [mode, setMode] = useState<"select" | "upload" | "replace">(
    initialUpload ? "upload" : "select",
  );
  const [drawing, setDrawing] = useState<"create" | "edit">();
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [png, setPng] = useState("");
  const [error, setError] = useState("");
  const visible = textures.filter((p) => p.toLowerCase().includes(search.toLowerCase().trim()));
  const items = useMemo(() => listRegisteredItems(vfs), [vfs]);
  const texture = references.nodes.get(path);
  const users = texture ? textureUsers(references, texture) : new Set<string>();
  const shared = items.filter((i) => users.has(i.path));
  function switchMode(next: typeof mode) {
    setMode(next);
    setError("");
    setPng("");
  }
  function apply() {
    try {
      changeTexture({
        itemPath,
        path: mode === "upload" ? name.trim() : path,
        png,
        replace: mode === "replace",
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  if (drawing) {
    const source = drawing === "edit" ? snapshot.files[path] : undefined;
    return (
      <PixelEditor
        path={drawing === "edit" ? path : undefined}
        source={source?.kind === "binary" ? source.base64 : undefined}
        shared={drawing === "edit" ? shared.length : 0}
        itemPath={itemPath}
        onClose={() => setDrawing(undefined)}
        onSaved={onSaved}
      />
    );
  }
  return (
    <Panel
      title={initialUpload ? "上传 PNG" : itemPath ? "更换物品贴图" : "贴图管理"}
      layout="picker"
      onClose={onClose}
    >
      <div
        className={
          initialUpload ? "hidden" : "flex shrink-0 flex-wrap gap-1 border-b border-ink/8 p-3"
        }
      >
        <button
          type="button"
          className="action text-emerald-300"
          onClick={() => setDrawing("create")}
        >
          <Plus size={16} />
          绘制新图
        </button>
        <button
          className="action"
          type="button"
          aria-pressed={mode === "select"}
          onClick={() => switchMode("select")}
        >
          已有贴图
        </button>
        <button
          className="action"
          type="button"
          aria-pressed={mode === "upload"}
          onClick={() => switchMode("upload")}
        >
          上传新图
        </button>
        {path && (
          <button
            className="action"
            type="button"
            aria-pressed={mode === "replace"}
            onClick={() => switchMode("replace")}
          >
            替换原图
          </button>
        )}
      </div>
      {mode === "select" ? (
        <>
          <div className="p-4 pb-0">
            <input
              type="search"
              aria-label="搜索贴图"
              className="control w-full"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文件名或路径"
            />
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-3 content-start gap-2 overflow-y-auto p-4 sm:grid-cols-5">
            {visible.map((p) => {
              const file = snapshot.files[p];
              if (file?.kind !== "binary") return null;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={p === path}
                  title={p}
                  onClick={() => setPath(p)}
                  className="relative flex min-w-0 flex-col items-center gap-2 rounded-lg border border-ink/8 bg-zinc-950 p-2 hover:border-ink/20 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-400/10"
                >
                  {p === path && (
                    <Check size={14} className="absolute top-1 right-1 text-emerald-300" />
                  )}
                  <Thumbnail data={file.base64} />
                  <span className="w-full truncate text-xs">{p.split("/").pop()}</span>
                </button>
              );
            })}
            {!visible.length && (
              <p className="col-span-full py-12 text-center text-zinc-400">没有匹配的 PNG 贴图</p>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {mode === "replace" && (
            <p className="rounded-lg bg-amber-400/10 p-3 text-amber-200 [overflow-wrap:anywhere]">
              将覆盖 {path}。已识别 {shared.length}{" "}
              件物品使用此图，所有引用都会同步变化。只想更改当前物品时，请上传新图。
            </p>
          )}
          <div className="flex items-center gap-4">
            <Thumbnail data={png} />
            <div className="flex-1">
              <PngInput
                label={png ? "重新选择 PNG" : "选择 PNG 文件"}
                onLoad={(data, filename) => {
                  setPng(data);
                  setError("");
                  const base = filename.toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
                  let candidate = base;
                  let n = 2;
                  while (textures.includes("RP/textures/items/" + candidate + ".png"))
                    candidate = base + "_" + n++;
                  setName(candidate);
                }}
              />
            </div>
          </div>
          {mode === "upload" && (
            <label className="grid gap-2">
              贴图文件名
              <input
                className="control"
                autoCapitalize="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <span className="break-all text-xs text-zinc-400">
                RP/textures/items/{name || "…"}.png
              </span>
            </label>
          )}
        </div>
      )}
      <div className="shrink-0 space-y-3 border-t border-ink/8 p-4">
        {mode === "select" && path && (
          <p className="truncate text-xs text-zinc-400" title={path}>
            {path} · {shared.length} 件物品引用
          </p>
        )}
        {error && (
          <p role="alert" className="text-red-300">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {mode === "select" && path && (
            <button
              type="button"
              className="action mr-auto px-2 text-emerald-300"
              onClick={() => setDrawing("edit")}
            >
              <Pencil size={15} />
              编辑贴图
            </button>
          )}
          <button type="button" className="action" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            disabled={mode === "select" ? !path : !png || (mode === "upload" && !name.trim())}
            onClick={apply}
            className="action primary"
          >
            {mode === "replace"
              ? "确认替换"
              : mode === "upload"
                ? itemPath
                  ? "上传并使用"
                  : "上传贴图"
                : itemPath
                  ? "使用此贴图"
                  : "查看文件"}
          </button>
        </div>
      </div>
    </Panel>
  );
}
