import {
  PLACEHOLDER_PNG_BASE64,
  type TextureAsset,
  VirtualFileSystem,
  listRegisteredItems,
  listTextureAssets,
} from "@mc-studio/bedrock";
import {
  Check,
  ImageIcon,
  Images,
  Pencil,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { PngInput } from "./PngInput.js";
import { PixelEditor } from "./PixelEditor.js";
import { TextureStatusBadge } from "./texture-editor/TextureStatusBadge.js";

function PickerThumb({ asset, large = false }: { asset: TextureAsset; large?: boolean }) {
  const box = large ? "size-14" : "size-14";
  if (asset.status === "real" && asset.base64) {
    return (
      <span className={`alpha-board grid ${box} shrink-0 place-items-center rounded-lg border border-zinc-700 p-1.5`}>
        <img
          alt=""
          className="size-full object-contain [image-rendering:pixelated]"
          src={`data:image/png;base64,${asset.base64}`}
        />
      </span>
    );
  }
  if (asset.status === "placeholder") {
    return (
      <span className={`alpha-board grid ${box} shrink-0 place-items-center rounded-lg border border-amber-400/30 text-amber-300`}>
        <ImageIcon size={large ? 24 : 20} />
      </span>
    );
  }
  return (
    <span className={`alpha-board grid ${box} shrink-0 place-items-center rounded-lg border border-red-400/30 text-red-300`}>
      <TriangleAlert size={large ? 24 : 20} />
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
  const isPlaceholder = item?.iconBase64 === PLACEHOLDER_PNG_BASE64;
  const isReal = Boolean(item?.iconBase64 && !isPlaceholder);
  const isMissing = Boolean(item?.iconKey && !item.iconBase64);
  const subtitle = isReal
    ? (item?.texturePath?.split("/").pop() ?? "真实贴图")
    : isPlaceholder
      ? "默认占位图"
      : isMissing
        ? item?.texturePath
          ? "贴图文件缺失，点击修复"
          : "图标未注册到 item_texture.json"
        : "未绑定贴图";
  const subtitleTone = isMissing ? "text-red-300" : isPlaceholder ? "text-amber-300" : "text-zinc-400";
  return (
    <>
      <button
        type="button"
        className={
          itemPath
            ? "mb-4 flex w-full items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 p-2 text-left hover:border-emerald-500"
            : "action text-emerald-300"
        }
        onClick={() => setOpen(true)}
      >
        {itemPath ? (
          <>
            {isReal && item?.iconBase64 ? (
              <span className="alpha-board grid size-14 shrink-0 place-items-center rounded-lg border border-zinc-700 p-1.5">
                <img
                  alt=""
                  className="size-full object-contain [image-rendering:pixelated]"
                  src={`data:image/png;base64,${item.iconBase64}`}
                />
              </span>
            ) : isPlaceholder ? (
              <span className="alpha-board grid size-14 shrink-0 place-items-center rounded-lg border border-amber-400/30 text-amber-300">
                <ImageIcon size={20} />
              </span>
            ) : (
              <span className="alpha-board grid size-14 shrink-0 place-items-center rounded-lg border border-red-400/30 text-red-300">
                <TriangleAlert size={20} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-emerald-300">
                {isMissing ? "修复或更换贴图" : "绘制或更换贴图"}
              </span>
              <span
                className={`block truncate text-xs ${subtitleTone}`}
                title={item?.texturePath}
              >
                {subtitle}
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
  const snapshot = useProjectStore((s) => s.snapshot);
  const changeTexture = useProjectStore((s) => s.changeTexture);
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const assets = useMemo(() => listTextureAssets(vfs), [vfs]);
  const selectable = useMemo(
    () => assets.filter((asset) => asset.path && asset.status !== "missing"),
    [assets],
  );
  const items = useMemo(() => listRegisteredItems(vfs), [vfs]);
  const item = itemPath ? items.find((entry) => entry.path === itemPath) : undefined;
  const [path, setPath] = useState(
    initialPath && selectable.some((asset) => asset.path === initialPath) ? initialPath : "",
  );
  const [mode, setMode] = useState<"select" | "upload" | "replace">(
    initialUpload ? "upload" : "select",
  );
  const [drawing, setDrawing] = useState<"create" | "edit">();
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [png, setPng] = useState("");
  const [error, setError] = useState("");
  const normalizedSearch = search.trim().toLowerCase();
  const visible = selectable.filter((asset) => {
    if (!normalizedSearch) return true;
    const haystack = [
      asset.fileName,
      asset.path ?? "",
      ...asset.atlasKeys,
      ...asset.items.flatMap((entry) => {
        const match = items.find((candidate) => candidate.path === entry.path);
        return [entry.identifier, match?.displayNameZh ?? "", match?.displayNameEn ?? ""];
      }),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedSearch);
  });
  const selectedAsset = selectable.find((asset) => asset.path === path);
  const shared = selectedAsset?.items ?? [];
  const sharedLabels = shared.map((entry) => {
    const match = items.find((candidate) => candidate.path === entry.path);
    return match?.displayNameZh ? `${match.displayNameZh}（${entry.identifier}）` : entry.identifier;
  });
  const currentItemAsset = item?.texturePath
    ? assets.find((asset) => asset.path === item.texturePath)
    : undefined;
  const alreadyBound = Boolean(itemPath && path && item?.texturePath === path);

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
    const source = drawing === "edit" && path ? snapshot.files[path] : undefined;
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

  const title = initialUpload
    ? "上传 PNG"
    : itemPath
      ? item?.iconKey && !item.iconBase64
        ? "修复或更换物品贴图"
        : "更换物品贴图"
      : "贴图管理";
  const applyLabel =
    mode === "replace"
      ? "确认替换"
      : mode === "upload"
        ? itemPath
          ? "上传并使用"
          : "上传贴图"
        : itemPath
          ? alreadyBound
            ? "当前已使用此贴图"
            : "使用此贴图"
          : "查看文件";
  const applyDisabled =
    mode === "select"
      ? !path || alreadyBound
      : mode === "replace"
        ? !png
        : !png || !name.trim();

  return (
    <Panel title={title} layout="picker" onClose={onClose}>
      <div
        className={
          initialUpload ? "hidden" : "flex shrink-0 flex-wrap gap-1 border-b border-zinc-800 p-3"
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
          type="button"
          className="action"
          aria-pressed={mode === "select"}
          onClick={() => switchMode("select")}
        >
          已有贴图
        </button>
        <button
          type="button"
          className="action"
          aria-pressed={mode === "upload"}
          onClick={() => switchMode("upload")}
        >
          上传新图
        </button>
        {path && (
          <button
            type="button"
            className="action"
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
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索文件名、路径或引用物品"
            />
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-4 sm:grid-cols-4">
            {visible.map((asset) => {
              if (!asset.path) return null;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-pressed={asset.path === path}
                  title={`${asset.path} · ${asset.width ?? "?"} × ${asset.height ?? "?"} px · ${asset.itemCount} 件物品引用`}
                  onClick={() => setPath(asset.path ?? "")}
                  className="relative flex min-w-0 flex-col items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2 hover:border-zinc-600 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-400/10"
                >
                  {asset.path === path && (
                    <Check size={14} className="absolute top-1 right-1 text-emerald-300" />
                  )}
                  <PickerThumb asset={asset} />
                  <span className="w-full truncate text-center text-xs">{asset.fileName}</span>
                  <span className="flex w-full items-center justify-center gap-1">
                    <TextureStatusBadge status={asset.status} />
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {asset.width && asset.height ? `${asset.width} × ${asset.height}` : "—"} ·{" "}
                    {asset.itemCount} 件引用
                  </span>
                </button>
              );
            })}
            {!visible.length && (
              <p className="col-span-full py-12 text-center text-zinc-400">
                没有匹配的 PNG 贴图
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {mode === "replace" && selectedAsset && (
            <div className="space-y-2 rounded-lg bg-amber-400/10 p-3 text-amber-200">
              <p className="[overflow-wrap:anywhere]">
                将覆盖 {path}。已识别 {shared.length} 件物品使用此图，所有引用都会同步变化
                {shared.length ? `（${sharedLabels.join("、")}）` : ""}
                。只想更改当前物品时，请使用“上传新图”或“绘制新图”。
              </p>
              {selectedAsset.status === "placeholder" && (
                <p className="text-xs text-amber-100/80">
                  当前文件是默认占位图，替换后会变成真实贴图。
                </p>
              )}
            </div>
          )}
          {mode === "upload" && itemPath && (
            <p className="rounded-lg bg-zinc-950/70 p-3 text-xs leading-5 text-zinc-400">
              将创建新的 PNG 文件，并只把当前物品的图标引用切换到新贴图；其他物品正在使用的旧贴图不会被修改。
            </p>
          )}
          <div className="flex items-center gap-4">
            {png ? (
              <span className="alpha-board grid size-14 shrink-0 place-items-center rounded-lg border border-zinc-700 p-1.5">
                <img
                  alt=""
                  className="size-full object-contain [image-rendering:pixelated]"
                  src={`data:image/png;base64,${png}`}
                />
              </span>
            ) : (
              <span className="alpha-board grid size-14 shrink-0 place-items-center rounded-lg border border-zinc-700 text-zinc-500">
                <ImageIcon size={20} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <PngInput
                label={png ? "重新选择 PNG" : "选择 PNG 文件"}
                onLoad={(data, filename) => {
                  setPng(data);
                  setError("");
                  const base =
                    filename
                      .toLowerCase()
                      .replace(/[^a-z0-9_-]+/g, "_")
                      .replace(/^_+|_+$/g, "") || "texture";
                  let candidate = base;
                  let n = 2;
                  while (Object.hasOwn(snapshot.files, `RP/textures/items/${candidate}.png`)) {
                    candidate = `${base}_${n}`;
                    n += 1;
                  }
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
                aria-label="贴图文件名"
                autoCapitalize="off"
                spellCheck={false}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <span className="break-all text-xs text-zinc-400">
                RP/textures/items/{name || "…"}.png
              </span>
            </label>
          )}
        </div>
      )}
      <div className="shrink-0 space-y-3 border-t border-zinc-800 p-4">
        {mode === "select" && path && (
          <p className="break-all text-xs leading-5 text-zinc-400">
            {path} · {selectedAsset?.width && selectedAsset.height
              ? `${selectedAsset.width} × ${selectedAsset.height} px · `
              : ""}
            {shared.length} 件物品引用
          </p>
        )}
        {mode === "select" && itemPath && path && (
          <div className="rounded-lg bg-zinc-950/70 p-3 text-xs leading-5 text-zinc-300">
            {alreadyBound ? (
              <p>当前物品 {item?.identifier} 已经使用此贴图，无需重复绑定。</p>
            ) : (
              <>
                <p>
                  将把物品 <code className="text-zinc-100">{item?.identifier}</code> 的贴图改为{" "}
                  {selectedAsset?.fileName}。影响范围仅此一件物品。
                </p>
                <p className="mt-1 text-zinc-400">
                  {item?.texturePath
                    ? currentItemAsset && currentItemAsset.itemCount > 1
                      ? `原贴图 ${currentItemAsset.fileName} 仍被另外 ${currentItemAsset.itemCount - 1} 件物品使用，其 atlas 条目会保留。`
                      : currentItemAsset
                        ? `原贴图 ${currentItemAsset.fileName} 不再被任何物品使用，其 atlas 条目会被移除；PNG 文件会保留，可在贴图库清理零引用时删除。`
                        : `原贴图 ${item.texturePath} 将不再被该物品引用。`
                    : "该物品当前没有可解析的贴图引用。"}
                </p>
              </>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-red-300 [overflow-wrap:anywhere]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {mode === "select" && path && selectedAsset?.status !== "missing" && (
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
            disabled={applyDisabled}
            onClick={apply}
            className="action primary"
          >
            {applyLabel}
          </button>
        </div>
      </div>
    </Panel>
  );
}
