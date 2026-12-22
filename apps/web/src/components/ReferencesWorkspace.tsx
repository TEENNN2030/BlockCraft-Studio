import {
  type Link,
  type Resource,
  VirtualFileSystem,
  replaceItemReferences,
  textureUsers,
} from "@mc-studio/bedrock";
import { ArrowLeft, ArrowUpRight, Network, Search } from "lucide-react";
import { useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { WorkspaceProps } from "../workspace.js";
import { Panel } from "./Panel.js";
import { type ChangePlan, ResourcePreview } from "./ResourcePreview.js";
import { issueRange } from "./ValidationPanel.js";

const labels = {
  item: "物品",
  block: "方块",
  entity: "实体",
  texture: "贴图",
  icon: "图标映射",
  language: "语言条目",
  recipe: "配方",
  file: "其他文件",
};
const status = {
  missing: "缺失",
  duplicate: "重复",
  external: "外部待核对",
  vanilla: "原版",
  local: "项目内",
};
function badge(r: Resource) {
  return (
    <span
      className={
        "chip " +
        (r.status === "missing" || r.status === "duplicate"
          ? "text-red-300"
          : r.status === "external"
            ? "text-amber-300"
            : "")
      }
    >
      {r.status === "local" ? labels[r.kind] : status[r.status]}
    </span>
  );
}
export function ReferencesWorkspace({ navigate, section }: WorkspaceProps) {
  const { references: index, snapshot, selectedPath, selectFile } = useProjectStore();
  const [plan, setPlan] = useState<ChangePlan>();
  const [query, setQuery] = useState(
    section === "edit" && selectedPath && (index.byPath.get(selectedPath)?.length ?? 0) !== 1
      ? selectedPath
      : "",
  );
  const [kind, setKind] = useState("");
  const [filter, setFilter] = useState("全部");
  const [trail, setTrail] = useState<string[]>(() =>
    section === "edit" && selectedPath
      ? (index.byPath.get(selectedPath) ?? []).slice(0, 1).map((n) => n.key)
      : [],
  );
  const [replace, setReplace] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const all = Array.from(index.nodes.values());
  const missing = (n: Resource) => n.status === "missing" || n.status === "duplicate";
  const orphan = (n: Resource) =>
    n.status === "local" &&
    ["texture", "icon", "language"].includes(n.kind) &&
    !n.incoming.length &&
    !n.id.startsWith("pack.");
  const filters: Record<string, (n: Resource) => boolean> = {
    全部: () => true,
    缺失或重复: missing,
    外部待核对: (n) => n.status === "external",
    未发现引用: orphan,
    共享贴图: (n) => n.kind === "texture" && textureUsers(index, n).size > 1,
  };
  const list = all.filter(
    (n) =>
      filters[filter]!(n) &&
      (!kind || n.kind === kind) &&
      [n.id, n.path, n.label].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const current = index.nodes.get(trail.at(-1) ?? "") ?? list[0];
  const editable = current?.incoming.filter((l) => l.editable) ?? [];
  const options = all.filter(
    (n) => n.kind === "item" && n.status === "local" && n.id !== current?.id,
  );
  function show(n: Resource) {
    setTrail((prev) => [...prev, n.key]);
    setError("");
  }
  function reset() {
    setTrail([]);
    setError("");
  }
  function open(n: Resource, pointer = n.pointer, visual = false) {
    if (!n.path) return;
    if (visual) {
      selectFile(n.path);
      navigate(n.kind === "item" ? "items" : n.kind === "recipe" ? "recipes" : "textures", "edit");
      return;
    }
    const file = snapshot.files[n.path];
    let range;
    if (file?.kind === "text" && pointer) {
      if (n.kind === "language") {
        const start = file.content
          .split(/\n/)
          .reduce(
            (state, line) =>
              state.found
                ? state
                : line.trimStart().startsWith(n.id + "=")
                  ? { found: true, offset: state.offset + line.indexOf(n.id) }
                  : { found: false, offset: state.offset + line.length + 1 },
            { found: false, offset: 0 },
          );
        if (start.found) range = { start: start.offset, end: start.offset + n.id.length };
      } else if (pointer.startsWith("@")) {
        const start = Number(pointer.slice(1));
        range = { start, end: start + (current?.id.length ?? 1) };
      } else range = issueRange(file.content, { pointer });
    }
    selectFile(n.path, range);
    navigate("files", "edit");
  }
  function rows(links: Link[], incoming: boolean) {
    return links.map((link, i) => {
      const source = index.nodes.get(link.from)!;
      const other = incoming ? source : index.nodes.get(link.to)!;
      return (
        <div
          key={i}
          className="flex min-w-0 items-center gap-1 border-b border-ink/8 py-2 last:border-none"
        >
          <button
            type="button"
            className="min-w-0 flex-1 rounded p-1 text-left hover:bg-ink/5"
            onClick={() => show(other)}
          >
            <span className="flex items-center gap-2 text-xs text-emerald-300">
              {link.role}
              {badge(other)}
            </span>
            <span className="mt-1 block break-all text-sm">
              {other.label ? other.label + " · " : ""}
              {other.id}
            </span>
            <code className="block truncate text-xs text-zinc-500" title={other.path}>
              {other.path}
            </code>
          </button>
          <button
            type="button"
            title={link.pointer}
            className="action px-2 text-xs"
            onClick={() => open(source, link.pointer)}
          >
            定位
            <ArrowUpRight size={14} />
          </button>
        </div>
      );
    });
  }
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page space-y-4">
        <div className="flex items-center gap-2">
          <Network className="text-emerald-300" size={22} />
          <h1 className="text-xl font-semibold">引用关系</h1>
          <span className="chip">{all.reduce((sum, n) => sum + n.outgoing.length, 0)} 条引用</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {Object.entries(filters).map(([name, test]) => (
            <button
              type="button"
              key={name}
              aria-pressed={filter === name}
              className="action px-2"
              onClick={() => {
                setFilter(name);
                reset();
              }}
            >
              {name} {all.filter(test).length}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="absolute top-3 left-3 text-zinc-400" />
            <input
              type="search"
              className="control w-full pl-9"
              aria-label="搜索引用"
              placeholder="名称、ID、语言键或文件路径"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                reset();
              }}
            />
          </div>
          <select
            className="control"
            aria-label="资源类型"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              reset();
            }}
          >
            <option value="">全部类型</option>
            {Object.entries(labels).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(15rem,2fr)_minmax(0,3fr)]">
          <div className="surface max-h-[28dvh] overflow-y-auto p-2 lg:max-h-[60dvh]">
            {list.map((n) => (
              <button
                type="button"
                className={
                  "block w-full rounded-lg p-3 text-left hover:bg-ink/5 " +
                  (current === n ? "bg-emerald-400/10" : "")
                }
                key={n.key}
                onClick={() => setTrail([n.key])}
              >
                <span className="flex items-center justify-between gap-1">
                  {badge(n)}
                  <span className="text-xs text-zinc-400">
                    被引用 {n.incoming.length} · 引用 {n.outgoing.length}
                  </span>
                </span>
                <strong className="mt-1 block truncate font-medium">{n.label || n.id}</strong>
                <code title={n.path} className="block truncate text-xs text-zinc-400">
                  {n.label ? n.id : n.path}
                </code>
              </button>
            ))}
            {!list.length && <p className="p-5 text-zinc-400">没有匹配的资源</p>}
          </div>
          {current && (
            <div className="surface space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {trail.length > 0 && (
                  <button
                    type="button"
                    className="action px-2"
                    onClick={() => setTrail(trail.slice(0, -1))}
                  >
                    <ArrowLeft size={15} />
                    返回
                  </button>
                )}
                {badge(current)}
                {current.path && (
                  <button
                    type="button"
                    className="action ml-auto text-xs"
                    onClick={() => open(current)}
                  >
                    打开文件
                  </button>
                )}
                {current.path && ["item", "recipe", "texture"].includes(current.kind) && (
                  <button
                    type="button"
                    className="action primary text-xs"
                    onClick={() => open(current, undefined, true)}
                  >
                    编辑{labels[current.kind]}
                  </button>
                )}
              </div>
              <div className="break-all">
                <h2 className="font-semibold">{current.label || current.id}</h2>
                {current.label && <code className="text-sm">{current.id}</code>}
                <p className="text-xs text-zinc-400">{current.path}</p>
              </div>
              {current.kind === "texture" && (
                <div className="flex flex-wrap gap-2">
                  {Array.from(textureUsers(index, current), (k) => (
                    <button
                      type="button"
                      key={k}
                      className="action ghost-outline max-w-full"
                      onClick={() => show(index.nodes.get(k)!)}
                    >
                      <span className="truncate">{index.nodes.get(k)?.id}</span>
                    </button>
                  ))}
                </div>
              )}
              {current.kind === "item" && editable.length > 0 && options.length > 0 && (
                <button
                  type="button"
                  className="action ghost-outline"
                  onClick={() => {
                    setReplace(true);
                    setError("");
                    setTarget("");
                  }}
                >
                  替换物品引用 · {editable.length}
                </button>
              )}
              <section>
                <h3 className="text-sm font-semibold">
                  被哪些内容引用 · {current.incoming.length}
                </h3>
                {rows(current.incoming, true)}
              </section>
              <section>
                <h3 className="text-sm font-semibold">
                  引用了哪些内容 · {current.outgoing.length}
                </h3>
                {rows(current.outgoing, false)}
              </section>
            </div>
          )}
        </div>
        <p className="text-xs leading-relaxed text-zinc-400">
          点击关联项继续追踪，点击「定位」查看引用所在字段。脚本仅查找已知 ID
          的直接文本，动态拼接和外部包内容需手动核对。
        </p>
        {index.skipped.length > 0 && (
          <details className="text-sm text-amber-300">
            <summary>有 {index.skipped.length} 个文件未能完整解析</summary>
            {index.skipped.map((p) => (
              <button
                type="button"
                key={p}
                className="action block max-w-full truncate"
                onClick={() => {
                  selectFile(p);
                  navigate("files", "edit");
                }}
              >
                {p}
              </button>
            ))}
          </details>
        )}
        {plan && (
          <ResourcePreview
            plan={plan}
            cancel={() => setPlan(undefined)}
            done={() => {
              setPlan(undefined);
              setReplace(false);
              setFilter("全部");
              setKind("");
              setQuery("");
              setTrail([target]);
            }}
          />
        )}
        {replace && current && (
          <Panel layout="picker" title="替换物品引用" onClose={() => setReplace(false)}>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <p className="break-all">将 {current.id} 在下列字段中的引用替换为</p>
              <select
                className="control w-full"
                aria-label="替换目标"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">选择项目物品</option>
                {options.map((n) => (
                  <option key={n.key} value={n.key}>
                    {n.label} {n.id}
                  </option>
                ))}
              </select>
              <p className="text-xs text-zinc-400">
                仅更新以下 {editable.length}{" "}
                处配方和组件字段。保留原物品定义、其他文本和脚本，可一次撤销。
              </p>
              {editable.map((l, i) => (
                <div key={i} className="break-all rounded-lg bg-ink/5 p-3">
                  <p>
                    {l.role} · {index.nodes.get(l.from)?.path}
                  </p>
                  <code className="text-xs text-zinc-400">{l.pointer}</code>
                </div>
              ))}
              {error && <p className="text-red-300">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-ink/8 p-3">
              <button type="button" className="action" onClick={() => setReplace(false)}>
                取消
              </button>
              <button
                type="button"
                className="action primary"
                disabled={!target}
                onClick={() => {
                  try {
                    const vfs = VirtualFileSystem.fromSnapshot(snapshot);
                    const destination = index.nodes.get(target);
                    if (!destination) throw new Error("目标物品已变化，请重新选择。");
                    replaceItemReferences(vfs, index, current, destination);
                    const manual = [
                      ...new Set([
                        ...index.unchecked,
                        ...current.incoming.filter((l) => !l.editable).map((l) => l.from),
                      ]),
                    ];
                    setPlan({
                      title: "替换引用影响预览",
                      base: snapshot,
                      result: vfs.toSnapshot(),
                      impact: { manual, references: editable.length },
                    });
                  } catch (err) {
                    setError(String(err));
                  }
                }}
              >
                预览替换
              </button>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
