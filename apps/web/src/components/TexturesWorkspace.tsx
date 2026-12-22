import { PLACEHOLDER_PNG_BASE64, textureUsers } from "@mc-studio/bedrock";
import { ImageIcon, Pencil, Plus, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { WorkspaceProps } from "../workspace.js";
import { PixelEditor } from "./PixelEditor.js";
import { TexturePanel } from "./TexturePanel.js";

export function TexturesWorkspace({ paths, section, navigate }: WorkspaceProps) {
  const { snapshot, selectedPath, selectFile, references } = useProjectStore();
  const [query, setQuery] = useState("");
  const [upload, setUpload] = useState(false);
  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of references.nodes.values())
      if (node.kind === "texture" && node.path)
        counts.set(node.path, textureUsers(references, node).size);
    return counts;
  }, [references]);
  const visible = paths.filter((p) => p.toLowerCase().includes(query.trim().toLowerCase()));
  const path =
    section === "edit" && selectedPath && paths.includes(selectedPath) ? selectedPath : undefined;
  const image = path ? snapshot.files[path] : undefined;
  function close() {
    navigate("textures");
  }
  function saved() {
    setQuery("");
    close();
  }
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page @container">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold sm:text-2xl">贴图编辑器</h1>
          <span className="text-xs text-zinc-400">{paths.length} 张</span>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              className="action border border-ink/12"
              onClick={() => setUpload(true)}
            >
              <Upload size={16} />
              上传 PNG
            </button>
            <button
              type="button"
              className="action primary"
              onClick={() => navigate("textures", "create")}
            >
              <Plus size={16} />
              新建贴图
            </button>
          </div>
        </div>
        <input
          type="search"
          aria-label="搜索贴图"
          className="control my-5 w-full bg-zinc-900"
          value={query}
          placeholder="搜索文件名或路径"
          onChange={(e) => setQuery(e.target.value)}
        />
        {!visible.length && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-ink/8 px-4 py-20 text-center text-zinc-400">
            <ImageIcon size={36} />
            {paths.length ? "没有匹配的 PNG 贴图。" : "新建一张透明画布，或上传 PNG 开始绘制。"}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5">
          {visible.map((p) => {
            const entry = snapshot.files[p];
            if (entry?.kind !== "binary") return null;
            const placeholder = entry.base64 === PLACEHOLDER_PNG_BASE64;
            return (
              <div key={p} className="min-w-0 rounded-xl border border-ink/8 bg-zinc-900">
                <button
                  type="button"
                  title={p}
                  onClick={() => {
                    selectFile(p);
                    navigate("textures", "edit");
                  }}
                  className="group w-full min-w-0 overflow-hidden rounded-xl border border-transparent bg-zinc-900 text-left hover:border-emerald-400/70"
                >
                  <span className="alpha-board relative grid h-36 place-items-center">
                    {placeholder ? (
                      <ImageIcon size={30} className="text-zinc-500" />
                    ) : (
                      <img
                        loading="lazy"
                        alt=""
                        src={"data:image/png;base64," + entry.base64}
                        className="size-24 object-contain [image-rendering:pixelated]"
                      />
                    )}
                    <span className="absolute top-2 right-2 rounded-md bg-zinc-950/70 p-2 text-zinc-300 group-hover:text-emerald-300">
                      <Pencil size={14} />
                    </span>
                  </span>
                  <span className="block p-3">
                    <span className="block truncate font-medium">{p.split("/").at(-1)}</span>
                    <span className="mt-1 block truncate text-xs text-zinc-400">
                      {placeholder ? "占位图 · " : ""}
                      {usage.get(p) ?? 0} 件物品引用
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="action w-full border-t border-ink/8 text-xs text-emerald-300"
                  onClick={() => {
                    selectFile(p);
                    navigate("references", "edit");
                  }}
                >
                  查看引用
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {upload && (
        <TexturePanel
          initialUpload
          onClose={() => setUpload(false)}
          onSaved={() => {
            setUpload(false);
            setQuery("");
          }}
        />
      )}
      {(section === "create" || image?.kind === "binary") && (
        <PixelEditor
          key={path ?? "new"}
          path={path}
          source={image?.kind === "binary" ? image.base64 : undefined}
          shared={path ? usage.get(path) : 0}
          onClose={close}
          onSaved={saved}
        />
      )}
    </div>
  );
}
