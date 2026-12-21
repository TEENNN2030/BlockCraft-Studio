import {
  type BedrockComponentSpec,
  VirtualFileSystem,
  getItemComponentSpec,
  isRecipeFilePath,
  listRegisteredItems,
  type parseItemDocument,
  readRecipe,
} from "@mc-studio/bedrock";
import { Code2, ListTree, SlidersHorizontal, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { RecipeEditor } from "./RecipeEditor.js";
import { ComponentInspector } from "./item-editor/ComponentInspector.js";
import { ComponentPanel } from "./item-editor/ComponentPanel.js";
import { ComponentPicker } from "./item-editor/ComponentPicker.js";
import { IdentityInspector } from "./item-editor/IdentityInspector.js";
import { ItemPreview } from "./item-editor/ItemPreview.js";
import { isIdentityComponent } from "./item-editor/itemEditorUtils.js";

interface ItemGuiEditorProps {
  parsed: ReturnType<typeof parseItemDocument>;
  filePath: string;
  onSwitchToCode: () => void;
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

function Drawer({
  side,
  label,
  onClose,
  children,
}: {
  side: "left" | "right";
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const position = side === "left" ? "inset-y-0 left-0 border-r" : "inset-y-0 right-0 border-l";
  const width = side === "left" ? "w-[min(19.5rem,88vw)]" : "w-[min(23rem,94vw)]";
  return (
    <dialog
      open
      data-drawer=""
      aria-label={label}
      className="fixed inset-0 z-40 m-0 h-full w-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 text-inherit"
    >
      <button
        type="button"
        aria-label={`关闭${label}遮罩`}
        className="absolute inset-0 cursor-default bg-black/60"
        onClick={onClose}
      />
      <aside
        className={`absolute ${position} ${width} flex flex-col border-zinc-800 bg-zinc-900 shadow-2xl`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-3 py-2">
          <span className="text-xs text-zinc-400">{label}</span>
          <button
            type="button"
            aria-label={`关闭${label}`}
            className="action min-h-8 px-2"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </aside>
    </dialog>
  );
}

export function ItemGuiEditor({ parsed, filePath, onSwitchToCode }: ItemGuiEditorProps) {
  const { snapshot, validation, setItemComponentValue, deleteItemComponent } = useProjectStore();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const isWide = useMediaQuery("(min-width: 1280px)");

  const [selected, setSelected] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState<"components" | "inspector" | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [recipeOpen, setRecipeOpen] = useState(false);

  const doc = parsed.ok ? parsed.doc : null;
  const vfs = useMemo(() => VirtualFileSystem.fromSnapshot(snapshot), [snapshot]);
  const registered = useMemo(
    () => (doc ? listRegisteredItems(vfs, filePath)[0] : undefined),
    [vfs, filePath, doc],
  );
  const recipeCount = useMemo(() => {
    if (!doc) return 0;
    return Object.entries(snapshot.files).filter(([path, file]) => {
      if (!isRecipeFilePath(path) || file.kind !== "text") return false;
      try {
        return readRecipe(file.content).output === doc.identifier;
      } catch {
        return false;
      }
    }).length;
  }, [snapshot, doc]);
  const itemIssues = useMemo(
    () => (doc ? validation.issues.filter((issue) => issue.path === filePath) : []),
    [validation, filePath, doc],
  );
  const attachedIds = useMemo(
    () => (doc ? Object.keys(doc.components).filter((id) => !isIdentityComponent(id)) : []),
    [doc],
  );
  const attachedSet = useMemo(() => new Set(attachedIds), [attachedIds]);

  useEffect(() => {
    if (!panelOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]:not([data-drawer])")) {
        setPanelOpen(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  if (!parsed.ok || !doc) {
    const error = parsed.ok ? "无法读取物品定义。" : parsed.error;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-md text-sm break-all text-red-400">{error}</p>
        <button
          type="button"
          onClick={onSwitchToCode}
          className="action border border-zinc-700 px-3 text-xs"
        >
          <Code2 size={15} />
          切换到代码视图修复
        </button>
      </div>
    );
  }

  const activeId =
    selected && !isIdentityComponent(selected) && doc.components[selected] !== undefined
      ? selected
      : null;
  const activeLabel = activeId ? (getItemComponentSpec(activeId)?.label ?? activeId) : "物品信息";

  function openComponent(id: string) {
    setSelected(id);
    if (isWide) return;
    setPanelOpen(isMobile ? "inspector" : null);
  }

  function openIdentity() {
    setSelected(null);
    if (!isWide) setPanelOpen("inspector");
  }

  function handlePick(spec: BedrockComponentSpec) {
    if (doc?.components[spec.id] === undefined) {
      setItemComponentValue(filePath, spec.id, structuredClone(spec.defaultValue));
    }
    setPickerOpen(false);
    setSelected(spec.id);
    if (!isWide) setPanelOpen(isMobile ? "inspector" : null);
  }

  function confirmRemoval(id: string) {
    deleteItemComponent(filePath, id);
    if (selected === id) setSelected(null);
    setPendingRemoval(null);
  }

  const panel = (
    <ComponentPanel
      components={doc.components}
      attachedIds={attachedIds}
      selected={activeId}
      issues={validation.issues}
      filePath={filePath}
      onSelect={openComponent}
      onAdd={() => setPickerOpen(true)}
      onRequestRemove={(id) => setPendingRemoval(id)}
    />
  );

  const inspector = activeId ? (
    <ComponentInspector
      doc={doc}
      filePath={filePath}
      componentId={activeId}
      issues={validation.issues}
      onRequestRemove={(id) => setPendingRemoval(id)}
      onSwitchToCode={onSwitchToCode}
    />
  ) : (
    <IdentityInspector
      doc={doc}
      filePath={filePath}
      issues={validation.issues}
      recipeCount={recipeCount}
      onNewRecipe={() => setRecipeOpen(true)}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800 bg-zinc-950/50 px-3 py-2 xl:hidden">
        <button
          type="button"
          className="action min-h-9 border border-zinc-700 px-3 text-xs"
          onClick={() => setPanelOpen("components")}
        >
          <ListTree size={15} />
          组件
          <span className="tabular-nums text-zinc-400">{attachedIds.length}</span>
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs text-zinc-400">
          {activeLabel}
        </span>
        <button
          type="button"
          className="action min-h-9 border border-zinc-700 px-3 text-xs md:hidden"
          onClick={() => setPanelOpen("inspector")}
        >
          <SlidersHorizontal size={15} />
          属性
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[16.5rem_minmax(0,1fr)_23rem]">
        {isWide && (
          <aside className="hidden min-h-0 border-r border-zinc-800 bg-zinc-900/35 xl:block">
            {panel}
          </aside>
        )}
        <section className="min-h-0 overflow-y-auto" aria-label="物品预览">
          <ItemPreview
            doc={doc}
            iconBase64={registered?.iconBase64}
            texturePath={registered?.texturePath}
            issues={itemIssues}
            onEditIdentity={openIdentity}
            onSelectComponent={openComponent}
          />
        </section>
        {!isMobile && (
          <aside className="hidden min-h-0 border-l border-zinc-800 bg-zinc-900/35 md:flex md:flex-col">
            {inspector}
          </aside>
        )}
      </div>

      {panelOpen === "components" && !isWide && (
        <Drawer side="left" label="组件面板" onClose={() => setPanelOpen(null)}>
          {panel}
        </Drawer>
      )}
      {panelOpen === "inspector" && isMobile && (
        <Drawer side="right" label="属性面板" onClose={() => setPanelOpen(null)}>
          {inspector}
        </Drawer>
      )}

      {pickerOpen && (
        <ComponentPicker
          attached={attachedSet}
          onClose={() => setPickerOpen(false)}
          onPick={handlePick}
        />
      )}

      {pendingRemoval && (
        <Panel layout="confirm" title="移除组件" onClose={() => setPendingRemoval(null)}>
          <div className="space-y-5 p-5">
            <p className="break-all">
              确定移除「{getItemComponentSpec(pendingRemoval)?.label ?? pendingRemoval}
              」吗？移除后可在顶部点击撤销恢复。
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="action" onClick={() => setPendingRemoval(null)}>
                取消
              </button>
              <button
                type="button"
                className="action bg-red-600 text-white hover:bg-red-500"
                onClick={() => confirmRemoval(pendingRemoval)}
              >
                移除组件
              </button>
            </div>
          </div>
        </Panel>
      )}

      {recipeOpen && (
        <RecipeEditor
          output={doc.identifier}
          onClose={() => setRecipeOpen(false)}
          onSaved={() => setRecipeOpen(false)}
        />
      )}
    </div>
  );
}
