import {
  type TextureAsset,
  VirtualFileSystem,
  listRegisteredItems,
  listTextureAssets,
} from "@mc-studio/bedrock";
import {
  ArrowUpRight,
  Link2,
  Pencil,
  Save,
  Trash2,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../../store/projectStore.js";
import { Panel } from "../Panel.js";
import { PngInput } from "../PngInput.js";
import { TextureStatusBadge, TextureThumb } from "./TextureStatusBadge.js";

interface TextureDetailPanelProps {
  assetId: string;
  onClose: () => void;
  onEdit: (asset: TextureAsset) => void;
  onSaveAs: (asset: TextureAsset) => void;
  onDeleted: (message: string) => void;
  onOpenItem: (itemPath: string) => void;
  /** Called after a missing texture is repaired: its library id changes to the new PNG path. */
  onRepaired: (newAssetId: string) => void;
}

export function TextureDetailPanel({
  assetId,
  onClose,
  onEdit,
  onSaveAs,
  onDeleted,
  onOpenItem,
  onRepaired,
}: TextureDetailPanelProps) {
  const snapshot = useProjectStore((s) => s.snapshot);
  const assignTextureToItem = useProjectStore((s) => s.assignTextureToItem);
  const deleteTexture = useProjectStore((s) => s.deleteTexture);
  const fixMissingTexture = useProjectStore((s) => s.fixMissingTexture);
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const assets = useMemo(() => listTextureAssets(vfs), [vfs]);
  const items = useMemo(() => listRegisteredItems(vfs), [vfs]);
  const asset = assets.find((entry) => entry.id === assetId);

  const [selectedItemPath, setSelectedItemPath] = useState("");
  const [bindMessage, setBindMessage] = useState("");
  const [bindError, setBindError] = useState("");
  const [fixMessage, setFixMessage] = useState("");
  const [fixError, setFixError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  if (!asset) return null;

  const selectedItem = items.find((item) => item.path === selectedItemPath);
  const currentAsset = selectedItem?.texturePath
    ? assets.find((entry) => entry.path === selectedItem.texturePath)
    : undefined;
  const alreadyBound = Boolean(asset.path && selectedItem?.texturePath === asset.path);
  const bindDisabled = !selectedItem || alreadyBound || !asset.path || asset.status === "missing";
  const deleteDisabled = asset.itemCount > 0 || asset.otherAtlas || !asset.path;
  const deleteReason = !asset.path
    ? "该条目没有对应的 PNG 文件（图标键未在 item_texture.json 中注册），无法删除。"
    : asset.items.length > 0
      ? `仍有 ${asset.items.length} 件物品引用此贴图，无法删除。请先为这些物品更换贴图。`
      : asset.otherAtlas
        ? "该贴图被其他 atlas（例如地形贴图）引用，无法删除。"
        : "";
  const canEdit = asset.status !== "missing";

  function handleBind() {
    if (!selectedItem || !asset?.path || bindDisabled) return;
    setBindError("");
    setBindMessage("");
    try {
      const result = assignTextureToItem(selectedItem.path, asset.path);
      if (!result.changed) {
        setBindMessage("该物品已经使用此贴图，未做更改。");
        return;
      }
      const parts = [
        `已绑定：${selectedItem.identifier} 现在使用 ${result.texturePath}（图标键 ${result.iconKey}）`,
      ];
      if (result.removedAtlasKeys.length) {
        parts.push(`已移除不再被任何物品使用的旧 atlas 条目：${result.removedAtlasKeys.join("、")}`);
      }
      if (result.orphanedPaths.length) {
        parts.push(
          `旧贴图文件已无引用但仍保留：${result.orphanedPaths.join("、")}（可在“清理零引用”中删除）`,
        );
      }
      setBindMessage(parts.join("。"));
    } catch (err) {
      setBindError(err instanceof Error ? err.message : String(err));
    }
  }

  function handleRepair(png: string) {
    if (!asset) return;
    setFixError("");
    setFixMessage("");
    try {
      const result = fixMissingTexture(asset.id, png);
      const keys = result.registeredKeys.length
        ? `，并注册图标键：${result.registeredKeys.join("、")}`
        : "";
      setFixMessage(`已修复：写入 ${result.path}${keys}`);
      onRepaired(result.path);
    } catch (err) {
      setFixError(err instanceof Error ? err.message : String(err));
    }
  }

  function handleDelete() {
    if (!asset) return;
    setDeleteError("");
    try {
      const result = deleteTexture(asset.id);
      const keys = result.removedAtlasKeys.length
        ? `，并移除 atlas 条目：${result.removedAtlasKeys.join("、")}`
        : "";
      onDeleted(`已删除贴图 ${result.path}${keys}。`);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Panel title="贴图详情" layout="picker" onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
        <section className="flex flex-col gap-4 sm:flex-row">
          <div
            className={`grid h-32 shrink-0 place-items-center rounded-xl border p-3 sm:w-40 ${
              asset.status === "missing"
                ? "alpha-board border-dashed border-red-400/40"
                : "alpha-board border-zinc-700"
            }`}
          >
            <TextureThumb asset={asset} imageClassName="max-h-28 max-w-full" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 truncate text-base font-semibold text-zinc-100">
                {asset.fileName}
              </h3>
              <TextureStatusBadge status={asset.status} />
              {asset.otherAtlas && (
                <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 text-[10px] leading-4 text-sky-300">
                  其他 atlas 引用
                </span>
              )}
            </div>
            <p className="break-all text-xs text-zinc-400">
              {asset.path ?? "未生成 PNG 文件（图标键尚未在 item_texture.json 注册）"}
            </p>
            <p className="text-xs text-zinc-400">
              尺寸：
              {asset.width && asset.height ? (
                <span className="tabular-nums">
                  {asset.width} × {asset.height} px
                </span>
              ) : (
                "文件缺失，尺寸未知"
              )}
            </p>
            <p className="text-xs text-zinc-400">
              引用物品：<span className="tabular-nums text-zinc-200">{asset.itemCount}</span> 件
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {asset.atlasKeys.length ? (
                asset.atlasKeys.map((key) => (
                  <code
                    key={key}
                    className="rounded bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-300"
                  >
                    {key}
                  </code>
                ))
              ) : (
                <span className="text-[11px] text-zinc-500">没有 atlas 条目指向此贴图</span>
              )}
            </div>
            {asset.status === "placeholder" && (
              <p className="pt-1 text-[11px] leading-5 text-amber-200">
                这是新物品自动生成的默认占位图（1 × 1 紫色像素），不代表真实美术资源。编辑并保存后会替换为真实贴图。
              </p>
            )}
            {asset.status === "missing" && (
              <p className="pt-1 text-[11px] leading-5 text-red-200">
                {asset.path
                  ? `item_texture.json 指向 ${asset.path}，但该 PNG 文件不存在。`
                  : `物品使用了图标键 ${asset.unregisteredIconKeys.join("、")}，但 item_texture.json 中没有对应条目。`}
              </p>
            )}
            {asset.otherAtlas && (
              <p className="pt-1 text-[11px] leading-5 text-sky-200">
                该 PNG 也被其他 atlas（例如 terrain_texture.json）引用，清理零引用时不会删除它。
              </p>
            )}
          </div>
        </section>

        {canEdit && (
          <section className="flex flex-wrap gap-2 border-t border-zinc-800 pt-4">
            <button
              type="button"
              className="action primary"
              onClick={() => onEdit(asset)}
            >
              <Pencil size={16} />
              编辑贴图
            </button>
            <button
              type="button"
              className="action border border-zinc-700"
              onClick={() => onSaveAs(asset)}
            >
              <Save size={16} />
              另存为新贴图
            </button>
          </section>
        )}

        {asset.status === "missing" && (
          <section className="space-y-2 rounded-xl border border-red-500/30 bg-red-950/20 p-3">
            <h4 className="flex items-center gap-2 text-sm font-medium text-red-200">
              <Wrench size={15} />
              修复缺失贴图
            </h4>
            <p className="text-xs leading-5 text-zinc-300">
              上传一张 PNG，会写入缺失的文件路径（或为未注册的图标键创建文件并注册 atlas 条目），物品预览与导出校验将随之恢复。
            </p>
            <PngInput label="选择 PNG 修复缺失贴图" onLoad={handleRepair} />
            {fixMessage && (
              <output className="block text-xs leading-5 text-emerald-300 [overflow-wrap:anywhere]">
                {fixMessage}
              </output>
            )}
            {fixError && (
              <p role="alert" className="text-xs text-red-300">
                {fixError}
              </p>
            )}
          </section>
        )}

        <section className="space-y-2 border-t border-zinc-800 pt-4">
          <h4 className="text-sm font-medium text-zinc-200">引用物品</h4>
          {asset.items.length ? (
            <ul className="space-y-1.5">
              {asset.items.map((item) => (
                <li
                  key={item.path}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <code className="block truncate text-xs text-zinc-200">{item.identifier}</code>
                    <span className="block truncate text-[11px] text-zinc-500" title={item.path}>
                      {item.path}
                      {item.iconKey ? ` · 图标键 ${item.iconKey}` : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="action min-h-8 px-2 text-xs text-emerald-300"
                    onClick={() => onOpenItem(item.path)}
                  >
                    <ArrowUpRight size={14} />
                    打开物品
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-xs text-zinc-400">
              暂无物品引用此贴图（零引用）。零引用贴图不会被自动删除，可在贴图库中手动删除，或使用“清理零引用”统一处理。
            </p>
          )}
        </section>

        <section className="space-y-2 border-t border-zinc-800 pt-4">
          <h4 className="flex items-center gap-2 text-sm font-medium text-zinc-200">
            <Link2 size={15} />
            绑定到物品
          </h4>
          <p className="text-xs leading-5 text-zinc-400">
            通过 item_texture.json 维护图标引用：优先复用指向此贴图的 atlas 条目，没有时新建唯一条目；原贴图条目仅在没有其他物品使用时移除。
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="min-w-0 flex-1 space-y-1">
              <span className="block text-[11px] text-zinc-500">选择物品</span>
              <select
                aria-label="选择要绑定的物品"
                className="control w-full"
                value={selectedItemPath}
                onChange={(event) => {
                  setSelectedItemPath(event.target.value);
                  setBindMessage("");
                  setBindError("");
                }}
              >
                <option value="">请选择物品…</option>
                {items.map((item) => (
                  <option key={item.path} value={item.path}>
                    {item.identifier}
                    {item.texturePath ? `（当前：${item.texturePath.split("/").pop()}）` : "（未绑定贴图）"}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="action border border-zinc-700"
              disabled={bindDisabled}
              onClick={handleBind}
            >
              绑定到所选物品
            </button>
          </div>
          {selectedItem && (
            <div className="rounded-lg bg-zinc-950/70 p-3 text-xs leading-5 text-zinc-300">
              {alreadyBound ? (
                <p>该物品已使用此贴图，无需重复绑定。</p>
              ) : !asset.path || asset.status === "missing" ? (
                <p>该贴图当前没有可用的 PNG 文件，无法绑定；请先修复缺失贴图。</p>
              ) : (
                <>
                  <p>
                    影响范围：仅更改物品 <code className="text-zinc-100">{selectedItem.identifier}</code>{" "}
                    的图标引用，其他物品不受影响。
                  </p>
                  <p className="mt-1 text-zinc-400">
                    {selectedItem.texturePath
                      ? currentAsset && currentAsset.itemCount > 1
                        ? `原贴图 ${currentAsset.fileName} 仍被另外 ${currentAsset.itemCount - 1} 件物品使用，其 atlas 条目会保留。`
                        : currentAsset
                          ? `原贴图 ${currentAsset.fileName} 不再被任何物品使用，其 atlas 条目会被移除；PNG 文件会保留，可在“清理零引用”中处理。`
                          : `原贴图 ${selectedItem.texturePath} 将不再被该物品引用。`
                      : "该物品当前没有可解析的贴图引用。"}
                  </p>
                </>
              )}
            </div>
          )}
          {bindMessage && (
            <output className="block text-xs leading-5 text-emerald-300 [overflow-wrap:anywhere]">
              {bindMessage}
            </output>
          )}
          {bindError && (
            <p role="alert" className="text-xs text-red-300">
              {bindError}
            </p>
          )}
        </section>

        <section className="space-y-2 border-t border-zinc-800 pt-4">
          <h4 className="flex items-center gap-2 text-sm font-medium text-zinc-200">
            <Trash2 size={15} />
            删除贴图
          </h4>
          {deleteReason && <p className="text-xs leading-5 text-zinc-400">{deleteReason}</p>}
          {!deleteDisabled && !deleteConfirm && (
            <button
              type="button"
              className="action danger border border-red-500/40"
              onClick={() => {
                setDeleteConfirm(true);
                setDeleteError("");
              }}
            >
              <Trash2 size={15} />
              删除贴图
            </button>
          )}
          {deleteConfirm && (
            <div className="space-y-2 rounded-lg border border-red-500/40 bg-red-950/20 p-3">
              <p className="flex items-start gap-2 text-xs leading-5 text-red-100">
                <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                <span className="[overflow-wrap:anywhere]">
                  确认删除 {asset.path}？同时会移除指向它的 atlas 条目：
                  {asset.atlasKeys.length ? asset.atlasKeys.join("、") : "无"}。没有物品引用该贴图，不会产生悬空引用；删除后可通过顶部“撤销”恢复。
                </span>
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="action"
                  onClick={() => setDeleteConfirm(false)}
                >
                  取消删除
                </button>
                <button
                  type="button"
                  className="action danger border border-red-500/40"
                  onClick={handleDelete}
                >
                  确认删除
                </button>
              </div>
            </div>
          )}
          {deleteError && (
            <p role="alert" className="text-xs text-red-300">
              {deleteError}
            </p>
          )}
        </section>
      </div>
      <div className="flex shrink-0 justify-end border-t border-zinc-800 p-3">
        <button type="button" className="action" onClick={onClose}>
          关闭
        </button>
      </div>
    </Panel>
  );
}
