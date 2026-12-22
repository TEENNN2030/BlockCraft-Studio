import { VirtualFileSystem, isItemFilePath, parseItemDocument } from "@mc-studio/bedrock";
import { ArrowLeft, Code2, Ellipsis, FolderClosed, SlidersHorizontal, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { WorkspaceProps } from "../workspace.js";
import { CreateItemView } from "./CreateItemView.js";
import { FileContent } from "./FileContent.js";
import { ItemGuiEditor } from "./ItemGuiEditor.js";
import { ItemsOverview } from "./ItemsOverview.js";
import { Panel } from "./Panel.js";
import { listRegisteredItems } from "@mc-studio/bedrock";
import { ItemWorkshop } from "./ItemWorkshop.js";

export function ItemsWorkspace({ section, navigate }: WorkspaceProps) {
  const { snapshot, selectedPath, selectFile, removeItem, references } = useProjectStore();
  const resource = selectedPath ? references.byPath.get(selectedPath)?.[0] : undefined;
  const uses = resource?.incoming.filter((l) => l.from !== resource.key) ?? [];
  const [tool, setTool] = useState<"more" | "delete" | "save" | "copy" | null>(null);
  const items = useMemo(
    () =>
      tool === "save" || tool === "copy"
        ? listRegisteredItems(VirtualFileSystem.fromSnapshot(snapshot))
        : [],
    [tool, snapshot],
  );
  const showGui = section === "edit";
  const parsed = useMemo(
    () =>
      showGui && isItemFilePath(selectedPath)
        ? parseItemDocument(VirtualFileSystem.fromSnapshot(snapshot), selectedPath)
        : null,
    [snapshot, selectedPath, showGui],
  );
  const doc = parsed?.ok ? parsed.doc : null;
  function closeTool() {
    setTool(null);
  }
  function openLibrary() {
    closeTool();
    navigate("items");
  }
  function openItem(path: string, mode: "gui" | "code") {
    selectFile(path);
    navigate("items", mode === "gui" ? "edit" : "code");
  }
  if (section === "create")
    return <CreateItemView onBack={openLibrary} onCreated={(path) => openItem(path, "gui")} />;
  if (section === "list" || !isItemFilePath(selectedPath))
    return (
      <div className="min-w-0 flex-1 overflow-y-auto">
        <ItemsOverview onOpenItem={openItem} onCreateNew={() => navigate("items", "create")} />
      </div>
    );
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="border-b border-ink/8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-3 py-2 sm:px-7 sm:py-4 lg:px-10">
          <button
            type="button"
            className="action px-2"
            aria-label="返回物品库"
            onClick={openLibrary}
          >
            <ArrowLeft size={18} />
            <span className="hidden sm:inline">物品库</span>
          </button>
          <div className="min-w-0 flex-1 sm:ml-2 sm:border-l sm:border-ink/8 sm:pl-5">
            <h1 className="truncate text-base font-semibold sm:text-lg">
              {doc?.displayNameZh ||
                doc?.displayNameEn ||
                doc?.identifier ||
                selectedPath?.split("/").pop()}
            </h1>
            <code className="block truncate text-xs text-zinc-400">
              {doc?.identifier ?? selectedPath}
            </code>
          </div>

          <div className="order-last flex w-full gap-1 rounded-xl bg-zinc-900 p-1 sm:order-none sm:w-auto">
            <button
              type="button"
              aria-pressed={showGui}
              className="action flex-1"
              onClick={() => navigate("items", "edit")}
            >
              <SlidersHorizontal size={16} />
              可视化
            </button>
            <button
              type="button"
              aria-pressed={!showGui}
              className="action flex-1"
              onClick={() => navigate("items", "code")}
            >
              <Code2 size={16} />
              JSON
            </button>
          </div>
          <button
            type="button"
            className="action"
            aria-label="物品操作"
            onClick={() => setTool("more")}
          >
            <Ellipsis size={18} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {parsed ? (
          <ItemGuiEditor
            key={selectedPath}
            parsed={parsed}
            filePath={selectedPath}
            onSwitchToCode={() => navigate("items", "code")}
            onReferences={() => navigate("references", "edit")}
          />
        ) : (
          <FileContent />
        )}
      </div>
      {(tool === "save" || tool === "copy") && (
        <ItemWorkshop
          mode={tool}
          items={items}
          selected={items.find((i) => i.path === selectedPath)}
          onClose={closeTool}
          onOpen={(p) => openItem(p, "gui")}
        />
      )}
      {tool === "more" && (
        <Panel title="物品操作" onClose={closeTool} layout="confirm">
          <div className="flex flex-col gap-2 p-3">
            {resource && (
              <button
                type="button"
                className="action justify-start"
                onClick={() => navigate("references", "edit")}
              >
                查看引用关系 · {uses.length} 处引用
              </button>
            )}
            <button type="button" className="action justify-start" onClick={() => setTool("copy")}>
              复制物品
            </button>
            <button type="button" className="action justify-start" onClick={() => setTool("save")}>
              保存为个人模板
            </button>
            <button
              type="button"
              className="action justify-start"
              onClick={() => navigate("files", "edit")}
            >
              <FolderClosed size={16} />
              在项目文件中查看
            </button>
            <button
              type="button"
              className="action danger justify-start"
              onClick={() => setTool("delete")}
            >
              <Trash2 size={16} />
              删除物品
            </button>
          </div>
        </Panel>
      )}
      {tool === "delete" && selectedPath && (
        <Panel title="删除物品" layout="confirm" onClose={closeTool}>
          <div className="space-y-5 p-5">
            <p className="[overflow-wrap:anywhere]">
              确定删除「{doc?.displayNameZh || selectedPath}」的物品定义吗？
            </p>
            {uses.length > 0 && (
              <div className="space-y-2">
                <p className="text-amber-300">以下 {uses.length} 处引用可能失效</p>
                <ul className="max-h-44 space-y-2 overflow-y-auto text-xs">
                  {uses.map((l, i) => (
                    <li key={i} className="break-all">
                      {l.role} · {references.nodes.get(l.from)?.path}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="action ghost-outline"
                  onClick={() => navigate("references", "edit")}
                >
                  查看或替换引用
                </button>
              </div>
            )}
            {!resource || references.skipped.length > 0 ? (
              <p className="text-xs text-amber-300">部分文件未能解析，引用列表可能不完整。</p>
            ) : null}
            <p className="text-xs text-zinc-400">只删除物品定义。配方、语言记录和贴图会保留。</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="action" onClick={closeTool}>
                取消
              </button>
              <button
                type="button"
                className="action bg-red-600 text-[#fff] hover:bg-red-500 hover:text-[#fff]"
                onClick={() => {
                  removeItem(selectedPath);
                  openLibrary();
                }}
              >
                确认删除
              </button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
