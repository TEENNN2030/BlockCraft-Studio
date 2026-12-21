import {
  type TextureAsset,
  type TextureStatus,
  VirtualFileSystem,
  listTextureAssets,
  planTextureCleanup,
} from "@mc-studio/bedrock";
import { Eye, ImageIcon, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { WorkspaceProps } from "../workspace.js";
import { Panel } from "./Panel.js";
import { PixelEditor } from "./PixelEditor.js";
import { TexturePanel } from "./TexturePanel.js";
import { TextureDetailPanel } from "./texture-editor/TextureDetailPanel.js";
import {
  TextureStatusBadge,
  TextureThumb,
} from "./texture-editor/TextureStatusBadge.js";

const FILTERS: Array<{ id: "all" | TextureStatus; label: string }> = [
  { id: "all", label: "全部" },
  { id: "real", label: "真实贴图" },
  { id: "placeholder", label: "默认占位图" },
  { id: "missing", label: "缺失贴图" },
];

export function TexturesWorkspace({ section, navigate }: WorkspaceProps) {
  const snapshot = useProjectStore((s) => s.snapshot);
  const selectedPath = useProjectStore((s) => s.selectedPath);
  const selectFile = useProjectStore((s) => s.selectFile);
  const cleanupTextures = useProjectStore((s) => s.cleanupTextures);
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const assets = useMemo(() => listTextureAssets(vfs), [vfs]);
  const plan = useMemo(() => planTextureCleanup(vfs), [vfs]);
  const counts = useMemo(
    () => ({
      all: assets.length,
      real: assets.filter((asset) => asset.status === "real").length,
      placeholder: assets.filter((asset) => asset.status === "placeholder").length,
      missing: assets.filter((asset) => asset.status === "missing").length,
    }),
    [assets],
  );

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TextureStatus>("all");
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupError, setCleanupError] = useState("");
  const [notice, setNotice] = useState("");
  const [editorInitialMode, setEditorInitialMode] = useState<"update" | "saveAs" | undefined>();

  const normalizedQuery = query.trim().toLowerCase();
  const visible = assets.filter((asset) => {
    if (statusFilter !== "all" && asset.status !== statusFilter) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      asset.fileName,
      asset.path ?? "",
      asset.id,
      ...asset.atlasKeys,
      ...asset.unregisteredIconKeys,
      ...asset.items.flatMap((item) => [item.identifier, item.path, item.iconKey ?? ""]),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const editingAsset =
    section === "edit" && selectedPath
      ? assets.find(
          (asset) =>
            asset.path === selectedPath &&
            (asset.status === "real" || asset.status === "placeholder"),
        )
      : undefined;
  const editingImage = editingAsset?.path ? snapshot.files[editingAsset.path] : undefined;
  const selectedAsset = selectedAssetId
    ? assets.find((asset) => asset.id === selectedAssetId)
    : undefined;
  const planTotal = plan.orphanAssets.length + plan.staleAtlasKeys.length;

  function openEditor(asset: TextureAsset) {
    if (!asset.path) return;
    setEditorInitialMode(undefined);
    selectFile(asset.path);
    navigate("textures", "edit");
  }

  function openSaveAs(asset: TextureAsset) {
    if (!asset.path) return;
    setEditorInitialMode("saveAs");
    selectFile(asset.path);
    setSelectedAssetId(null);
    navigate("textures", "edit");
  }

  function openItem(itemPath: string) {
    setSelectedAssetId(null);
    selectFile(itemPath);
    navigate("items", "edit");
  }

  function closeEditor() {
    setEditorInitialMode(undefined);
    navigate("textures");
  }

  function confirmCleanup() {
    setCleanupError("");
    try {
      const result = cleanupTextures();
      setCleanupOpen(false);
      setNotice(
        `已清理 ${result.removedFiles.length} 个零引用贴图、${result.removedAtlasKeys.length} 个失效 atlas 条目。`,
      );
    } catch (err) {
      setCleanupError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page @container">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold sm:text-2xl">贴图编辑器</h1>
          <span className="text-xs text-zinc-400">
            {assets.length} 项 · {counts.real} 真实 / {counts.placeholder} 占位 / {counts.missing} 缺失
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              className="action border border-zinc-700"
              onClick={() => setUploadOpen(true)}
            >
              <Upload size={16} />
              上传 PNG
            </button>
            <button
              type="button"
              className="action border border-zinc-700"
              disabled={planTotal === 0}
              title={
                planTotal === 0
                  ? "没有零引用贴图或失效的 atlas 条目"
                  : `将删除 ${plan.orphanAssets.length} 个零引用 PNG 和 ${plan.staleAtlasKeys.length} 个失效 atlas 条目`
              }
              onClick={() => {
                setCleanupError("");
                setCleanupOpen(true);
              }}
            >
              <Trash2 size={16} />
              清理零引用{planTotal > 0 ? ` (${planTotal})` : ""}
            </button>
            <button
              type="button"
              className="action primary"
              onClick={() => {
                setEditorInitialMode(undefined);
                navigate("textures", "create");
              }}
            >
              <Plus size={16} />
              新建贴图
            </button>
          </div>
        </div>

        {notice && (
          <output
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs leading-5 text-emerald-200"
          >
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice}</span>
            <button
              type="button"
              aria-label="关闭提示"
              className="action min-h-6 shrink-0 px-1"
              onClick={() => setNotice("")}
            >
              <X size={14} />
            </button>
          </output>
        )}

        <div className="my-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="search"
            aria-label="搜索贴图"
            className="control w-full bg-zinc-900 sm:max-w-sm"
            value={query}
            placeholder="搜索文件名、路径、atlas 键或引用物品"
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={statusFilter === filter.id}
                className="action min-h-9 border border-zinc-800 px-2.5 text-xs"
                onClick={() => setStatusFilter(filter.id)}
              >
                {filter.label} ({counts[filter.id]})
              </button>
            ))}
          </div>
        </div>

        {!assets.length ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-zinc-800 px-4 py-20 text-center text-zinc-400">
            <ImageIcon size={36} />
            还没有贴图。新建一张透明画布，或上传 PNG 开始绘制。
          </div>
        ) : !visible.length ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-zinc-800 px-4 py-20 text-center text-zinc-400">
            <ImageIcon size={36} />
            没有匹配的贴图。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4">
            {visible.map((asset) => (
              <article
                key={asset.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 transition-colors hover:border-emerald-400/60"
              >
                <button
                  type="button"
                  title={asset.path ?? asset.id}
                  aria-label={
                    asset.status === "missing"
                      ? `查看并修复 ${asset.fileName}`
                      : `编辑贴图 ${asset.fileName}`
                  }
                  onClick={() =>
                    asset.status === "missing"
                      ? setSelectedAssetId(asset.id)
                      : openEditor(asset)
                  }
                  className="block w-full text-left"
                >
                  <span
                    className={`alpha-board relative grid h-36 place-items-center p-3 ${
                      asset.status === "missing"
                        ? "border-b border-dashed border-red-400/30"
                        : "border-b border-zinc-800"
                    }`}
                  >
                    <TextureThumb asset={asset} imageClassName="max-h-28 max-w-full" />
                    <span className="absolute top-2 right-2">
                      <TextureStatusBadge status={asset.status} />
                    </span>
                    {asset.otherAtlas && (
                      <span className="absolute bottom-2 left-2 rounded-full border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 text-[10px] leading-4 text-sky-300">
                        其他 atlas 引用
                      </span>
                    )}
                  </span>
                  <span className="block space-y-1 p-3 pb-2">
                    <span className="flex items-center gap-2">
                      <span
                        className="min-w-0 flex-1 truncate font-medium text-zinc-100"
                        title={asset.fileName}
                      >
                        {asset.fileName}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">
                        {asset.width && asset.height
                          ? `${asset.width} × ${asset.height} px`
                          : "尺寸未知"}
                      </span>
                    </span>
                    <span
                      className="block truncate text-[11px] text-zinc-500"
                      title={asset.path ?? asset.id}
                    >
                      {asset.path ?? "未生成 PNG 文件（图标键未注册）"}
                    </span>
                    <span className="block text-xs text-zinc-400">
                      {asset.itemCount > 0
                        ? `${asset.itemCount} 件物品引用`
                        : "0 件物品引用（零引用）"}
                    </span>
                    {asset.atlasKeys.length > 0 && (
                      <span
                        className="block truncate text-[11px] text-zinc-500"
                        title={asset.atlasKeys.join(", ")}
                      >
                        atlas 键：{asset.atlasKeys.join(", ")}
                      </span>
                    )}
                  </span>
                </button>
                <div className="mt-auto flex items-center gap-1 border-t border-zinc-800 px-2 py-1">
                  <button
                    type="button"
                    className="action min-h-8 flex-1 px-2 text-xs"
                    aria-label={`查看详情 ${asset.fileName}`}
                    onClick={() => setSelectedAssetId(asset.id)}
                  >
                    <Eye size={14} />
                    详情{asset.itemCount > 0 ? ` · ${asset.itemCount} 引用` : ""}
                  </button>
                  {asset.status !== "missing" && (
                    <button
                      type="button"
                      className="action min-h-8 px-2 text-xs text-emerald-300"
                      aria-label={`另存为新贴图 ${asset.fileName}`}
                      onClick={() => openSaveAs(asset)}
                    >
                      <Pencil size={14} />
                      另存
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {uploadOpen && (
        <TexturePanel
          initialUpload
          onClose={() => setUploadOpen(false)}
          onSaved={() => {
            setUploadOpen(false);
            setQuery("");
            setNotice("已上传 PNG 贴图。");
          }}
        />
      )}

      {cleanupOpen && (
        <Panel
          title="清理零引用贴图"
          layout="picker"
          onClose={() => {
            setCleanupOpen(false);
            setCleanupError("");
          }}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <p className="text-xs leading-5 text-zinc-300">
              将删除没有任何物品引用的 PNG 文件，以及没有被任何物品使用的
              item_texture.json 条目。被物品引用的贴图、其他 atlas（例如地形贴图）引用的文件不会受影响。操作后可通过顶部“撤销”恢复。
            </p>
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-zinc-200">
                零引用 PNG 文件（{plan.orphanAssets.length}）
              </h3>
              {plan.orphanAssets.length ? (
                <ul className="space-y-1.5">
                  {plan.orphanAssets.map((asset) => (
                    <li
                      key={asset.id}
                      className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2"
                    >
                      <span className="alpha-board grid size-12 shrink-0 place-items-center rounded-md border border-zinc-700 p-1">
                        <TextureThumb asset={asset} imageClassName="max-h-10 max-w-full" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-zinc-100">
                            {asset.fileName}
                          </span>
                          <TextureStatusBadge status={asset.status} />
                          <span className="text-[11px] tabular-nums text-zinc-500">
                            {asset.width && asset.height
                              ? `${asset.width} × ${asset.height} px`
                              : "尺寸未知"}
                          </span>
                        </span>
                        <span
                          className="block truncate text-[11px] text-zinc-500"
                          title={asset.path}
                        >
                          {asset.path}
                        </span>
                        <span className="block text-[11px] text-zinc-400">
                          0 件物品引用
                          {asset.atlasKeys.length
                            ? ` · atlas 键：${asset.atlasKeys.join(", ")}`
                            : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-3 text-xs text-zinc-500">
                  没有零引用 PNG 文件。
                </p>
              )}
            </section>
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-zinc-200">
                失效的 atlas 条目（{plan.staleAtlasKeys.length}）
              </h3>
              {plan.staleAtlasKeys.length ? (
                <ul className="space-y-1.5">
                  {plan.staleAtlasKeys.map((entry) => (
                    <li
                      key={entry.key}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs"
                    >
                      <code className="text-zinc-100">{entry.key}</code>
                      <span className="text-zinc-500">→</span>
                      <code className="min-w-0 break-all text-zinc-400">
                        {entry.texturePath || "（无路径）"}
                      </code>
                      <span className="ml-auto text-[11px] text-zinc-500">没有物品使用此图标键</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-3 text-xs text-zinc-500">
                  没有失效的 atlas 条目。
                </p>
              )}
            </section>
            {cleanupError && (
              <p role="alert" className="text-xs text-red-300">
                {cleanupError}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-zinc-800 p-4">
            <button type="button" className="action" onClick={() => setCleanupOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="action primary"
              disabled={planTotal === 0}
              onClick={confirmCleanup}
            >
              确认清理（删除 {plan.orphanAssets.length} 个文件、{plan.staleAtlasKeys.length} 个条目）
            </button>
          </div>
        </Panel>
      )}

      {selectedAsset && (
        <TextureDetailPanel
          assetId={selectedAsset.id}
          onClose={() => setSelectedAssetId(null)}
          onEdit={(asset) => {
            setSelectedAssetId(null);
            openEditor(asset);
          }}
          onSaveAs={openSaveAs}
          onDeleted={(message) => {
            setSelectedAssetId(null);
            setNotice(message);
          }}
          onOpenItem={openItem}
          onRepaired={(newAssetId) => setSelectedAssetId(newAssetId)}
        />
      )}

      {section === "create" && (
        <PixelEditor
          key="new"
          onClose={closeEditor}
          onSaved={closeEditor}
        />
      )}
      {editingAsset?.path && editingImage?.kind === "binary" && (
        <PixelEditor
          key={editingAsset.path}
          path={editingAsset.path}
          source={editingImage.base64}
          shared={editingAsset.itemCount}
          initialMode={editorInitialMode}
          onClose={closeEditor}
          onSaved={closeEditor}
        />
      )}
    </div>
  );
}
