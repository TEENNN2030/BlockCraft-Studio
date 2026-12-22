import { VirtualFileSystem, removeItemSafely, renameItemIdentifier } from "@mc-studio/bedrock";
import { useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { type ChangePlan, ResourcePreview } from "./ResourcePreview.js";

export function ItemChangePanel({
  path,
  mode,
  close,
  done,
}: {
  path: string;
  mode: "rename" | "delete";
  close: () => void;
  done: () => void;
}) {
  const { snapshot, references: index } = useProjectStore();
  const node = index.byPath.get(path)?.find((n) => n.kind === "item");
  const deleting = mode === "delete";
  const [namespace, setNamespace] = useState(node?.id.split(":")[0] ?? "");
  const [short, setShort] = useState(node?.id.split(":")[1] ?? "");
  const [replacement, setReplacement] = useState("");
  const [remove, setRemove] = useState<string[]>([]);
  const [cleanup, setCleanup] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<ChangePlan>();
  const links = node?.incoming.filter((l) => l.from !== node.key) ?? [];
  const recipes = [
    ...new Set(
      links
        .filter((l) => l.editable && index.nodes.get(l.from)?.kind === "recipe")
        .map((l) => l.from),
    ),
  ];
  const manual = [
    ...new Set([...index.skipped, ...links.filter((l) => !l.editable).map((l) => l.from)]),
  ];
  const unresolved = links.filter((l) => l.editable && !replacement && !remove.includes(l.from));
  const valid = node?.status === "local";
  function preview() {
    try {
      const draft = VirtualFileSystem.fromSnapshot(snapshot);
      if (deleting) {
        removeItemSafely(draft, path, {
          replacement,
          recipes: remove,
          cleanup,
          allowUnresolved: reviewed,
        });
        setPlan({
          title: "删除影响预览",
          base: snapshot,
          result: draft.toSnapshot(),
          selectedPath: null,
          impact: {
            manual: [...new Set([...manual, ...index.unchecked])],
            references: links.filter((l) => l.editable && !remove.includes(l.from)).length,
          },
        });
      } else {
        const impact = renameItemIdentifier(draft, path, namespace.trim(), short.trim());
        setPlan({
          title: "重命名影响预览",
          base: snapshot,
          result: draft.toSnapshot(),
          selectedPath: impact.path,
          impact,
        });
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  return (
    <>
      <Panel title={deleting ? "删除物品" : "修改物品标识符"} layout="picker" onClose={close}>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          <p className="break-all font-mono text-emerald-300">
            {node?.id} · {path}
          </p>
          {!valid && (
            <p role="alert" className="text-red-300">
              定义缺失或重复，无法确认引用归属，请先在项目文件中修复。
            </p>
          )}
          {!deleting && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  命名空间
                  <input
                    className="control min-w-0"
                    value={namespace}
                    onChange={(e) => setNamespace(e.target.value)}
                  />
                </label>
                <label className="grid gap-1">
                  物品 ID
                  <input
                    className="control min-w-0"
                    value={short}
                    onChange={(e) => setShort(e.target.value)}
                  />
                </label>
              </div>
              <p className="text-xs text-zinc-400">
                同步文件名、标准语言键与已识别的物品引用。配方自身
                ID、图标键、PNG、脚本及其他文本不会改写。
              </p>
            </>
          )}
          <div className="space-y-2">
            <strong>外部引用 · {links.length} 处</strong>
            {links.map((l) => (
              <div
                key={`${l.from}:${l.pointer}`}
                className="break-all rounded-lg bg-ink/5 p-2 text-xs"
              >
                <span className={l.editable ? "text-emerald-300" : "text-amber-300"}>
                  {l.editable ? l.role : `${l.role} · 只读`}
                </span>{" "}
                · {l.from}
                <code className="mt-1 block text-zinc-400">{l.pointer}</code>
              </div>
            ))}
          </div>
          {deleting && (
            <>
              {links.some((l) => l.editable) && (
                <label className="grid gap-1">
                  替换剩余引用为
                  <select
                    className="control w-full"
                    value={replacement}
                    onChange={(e) => setReplacement(e.target.value)}
                  >
                    <option value="">不替换</option>
                    {[...index.nodes.values()]
                      .filter((n) => n.kind === "item" && n.path !== path && n.status === "local")
                      .map((n) => (
                        <option key={n.key} value={n.key}>
                          {n.label} · {n.id}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {recipes.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="mb-2">一并删除的配方（默认保留）</legend>
                  {recipes.map((file) => (
                    <label className="flex items-center gap-2 break-all" key={file}>
                      <input
                        type="checkbox"
                        checked={remove.includes(file)}
                        onChange={(e) =>
                          setRemove(
                            e.target.checked ? [...remove, file] : remove.filter((p) => p !== file),
                          )
                        }
                      />
                      {file}
                    </label>
                  ))}
                </fieldset>
              )}
              {!!manual.length && (
                <label className="flex gap-2 text-amber-300">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  我已核对只读或未解析文件，理解其引用不会自动修改：{manual.join("、")}
                </label>
              )}
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  disabled={
                    !!manual.length || !!index.textureSafety.blocked || !!index.unchecked.length
                  }
                  checked={cleanup}
                  onChange={(e) => setCleanup(e.target.checked)}
                />
                同时清理此物品独占的标准语言键、图标映射和可安全删除的物品贴图
              </label>
              {index.textureSafety.blocked && (
                <p className="text-xs text-amber-300">
                  {index.textureSafety.blocked}，保留关联语言及贴图文件。
                </p>
              )}
              {!!unresolved.length && (
                <p className="text-amber-300">
                  还有 {unresolved.length} 处引用未处理，请先替换引用或选择关联配方。
                </p>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="break-all text-red-300">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-ink/10 p-3">
          <button className="action" type="button" onClick={close}>
            取消
          </button>
          <button
            className="action primary"
            type="button"
            disabled={
              !valid || (deleting && (!!unresolved.length || (!!manual.length && !reviewed)))
            }
            onClick={preview}
          >
            预览变更
          </button>
        </div>
      </Panel>
      {plan && <ResourcePreview plan={plan} cancel={() => setPlan(undefined)} done={done} />}
    </>
  );
}
