import { FolderTree, SlidersHorizontal } from "lucide-react";
import { useProjectStore } from "../store/projectStore.js";
import { type WorkspaceProps, modules } from "../workspace.js";
import { FileContent } from "./FileContent.js";
import { FileTree } from "./FileTree.js";
import { TextureButton } from "./TexturePanel.js";

export function FilesWorkspace({ paths, section, navigate, module }: WorkspaceProps) {
  const { selectedPath, selectFile, references } = useProjectStore();
  const selected = selectedPath && module.matches(selectedPath) ? selectedPath : null;
  const editor =
    selected &&
    modules.find(
      (entry) => (entry.group === "content" || entry.id === "textures") && entry.matches(selected),
    );
  const showTree = section === "list" || !selected;
  return (
    <>
      <aside
        className={`min-h-0 w-full shrink-0 flex-col border-ink/8 bg-zinc-900/60 md:flex md:w-56 md:border-r lg:w-64 xl:w-72 ${showTree ? "flex" : "hidden"}`}
      >
        {module.id === "resources" && (
          <div className="border-b border-ink/8 p-2">
            <TextureButton onSaved={() => navigate("resources", "edit")} />
          </div>
        )}
        <FileTree
          title={module.label}
          paths={paths}
          selectedPath={selected}
          onSelectFile={(path) => {
            selectFile(path);
            navigate(module.id, "edit");
          }}
        />
        {paths.length === 0 && <p className="px-4 py-6 text-center text-zinc-400">暂无文件</p>}
      </aside>
      <div className={`min-w-0 flex-1 flex-col md:flex ${showTree ? "hidden" : "flex"}`}>
        <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-ink/8 px-2 md:px-4">
          <button type="button" className="action md:hidden" onClick={() => navigate(module.id)}>
            <FolderTree size={16} />
            目录
          </button>
          <code className="min-w-0 truncate text-xs text-zinc-400" title={selected ?? undefined}>
            {selected ?? module.label}
          </code>
          {selected && references.byPath.has(selected) && (
            <button
              type="button"
              className="action px-2 text-xs"
              onClick={() => navigate("references", "edit")}
            >
              引用
            </button>
          )}
          {editor && (
            <button
              type="button"
              className="action ml-auto text-emerald-300"
              onClick={() => navigate(editor.id, "edit")}
            >
              <SlidersHorizontal size={16} />
              可视化编辑
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1">
          {selected ? (
            <FileContent />
          ) : (
            <div className="grid h-full place-items-center text-zinc-400">选择文件以查看或编辑</div>
          )}
        </div>
      </div>
    </>
  );
}
