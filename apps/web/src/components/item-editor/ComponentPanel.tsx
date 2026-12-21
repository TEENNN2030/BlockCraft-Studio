import { getItemComponentSpec, type ValidationIssue } from "@mc-studio/bedrock";
import { ChevronDown, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  groupAttachedComponents,
  issuesForComponent,
  summarizeComponentValue,
} from "./itemEditorUtils.js";

interface Props {
  components: Record<string, unknown>;
  attachedIds: string[];
  selected: string | null;
  issues: ValidationIssue[];
  filePath: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRequestRemove: (id: string) => void;
}

function StatusDot({ issues }: { issues: ValidationIssue[] }) {
  const hasError = issues.some((item) => item.severity === "error");
  const hasWarning = issues.some((item) => item.severity === "warning");
  const color = hasError ? "bg-red-400" : hasWarning ? "bg-amber-400" : "bg-zinc-600";
  const label = hasError ? "存在错误" : hasWarning ? "存在警告" : "正常";
  return (
    <span
      className={`mt-1.5 size-1.5 shrink-0 rounded-full ${color}`}
      title={label}
      aria-label={label}
    />
  );
}

export function ComponentPanel({
  components,
  attachedIds,
  selected,
  issues,
  filePath,
  onSelect,
  onAdd,
  onRequestRemove,
}: Props) {
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const query = search.trim().toLowerCase();

  const groups = useMemo(() => groupAttachedComponents(attachedIds), [attachedIds]);

  const visibleGroups = useMemo(() => {
    return groups
      .map((group) => {
        const ids = group.ids.filter((id) => {
          if (!query) return true;
          const spec = getItemComponentSpec(id);
          const haystack = [
            spec?.label ?? id,
            id,
            spec?.summary ?? "",
            group.label,
            spec ? summarizeComponentValue(spec, components[id]) : "",
          ]
            .join(" ")
            .toLowerCase();
          return haystack.includes(query);
        });
        return { ...group, ids };
      })
      .filter((group) => group.ids.length > 0);
  }, [groups, components, query]);

  function toggleGroup(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-zinc-800 px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold">物品组件</h2>
            <span className="text-xs tabular-nums text-zinc-400">{attachedIds.length}</span>
          </div>
          <button
            type="button"
            className="action primary min-h-8 px-2.5 text-xs"
            onClick={onAdd}
          >
            <Plus size={14} />
            添加组件
          </button>
        </div>
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="search"
            aria-label="筛选已添加的组件"
            placeholder="筛选组件名称、用途或 ID"
            className="control min-h-8 w-full py-1 pl-8 text-xs"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {attachedIds.length === 0 ? (
          <div className="mx-1 mt-2 rounded-xl border border-dashed border-zinc-800 px-3 py-6 text-center text-xs leading-relaxed text-zinc-400">
            还没有属性组件。
            <br />
            点击「添加组件」为物品配置伤害、耐久、食物等能力。
          </div>
        ) : visibleGroups.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-zinc-500">没有匹配的组件</p>
        ) : (
          visibleGroups.map((group) => {
            const isCollapsed = !query && collapsed.has(group.id);
            return (
              <div key={group.id} className="mb-2">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium tracking-wide text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                >
                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <span>{group.label}</span>
                  <span className="ml-auto tabular-nums text-zinc-500">{group.ids.length}</span>
                </button>
                {!isCollapsed && (
                  <ul className="space-y-0.5">
                    {group.ids.map((id) => {
                      const spec = getItemComponentSpec(id);
                      const label = spec?.label ?? id;
                      const summary = spec
                        ? summarizeComponentValue(spec, components[id])
                        : "未识别组件 · 原始 JSON";
                      const componentIssues = issuesForComponent(issues, filePath, id);
                      const isSelected = selected === id;
                      return (
                        <li key={id} className="flex items-stretch gap-0.5">
                          <button
                            type="button"
                            onClick={() => onSelect(id)}
                            aria-pressed={isSelected}
                            title={spec?.summary ?? id}
                            className={`flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                              isSelected
                                ? "bg-emerald-500/12 ring-1 ring-emerald-500/35 ring-inset"
                                : "hover:bg-zinc-800/70"
                            }`}
                          >
                            <StatusDot issues={componentIssues} />
                            <span className="min-w-0 flex-1">
                              <span
                                className={`block truncate text-[13px] leading-5 ${
                                  isSelected
                                    ? "font-semibold text-emerald-100"
                                    : "font-medium text-zinc-200"
                                }`}
                              >
                                {label}
                              </span>
                              <span className="block truncate text-[11px] leading-4 text-zinc-500">
                                {summary}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`移除${label}`}
                            title="移除组件"
                            onClick={() => onRequestRemove(id)}
                            className="action min-h-0 w-7 shrink-0 rounded-lg px-0 text-zinc-500 opacity-70 hover:bg-red-500/10 hover:text-red-300 hover:opacity-100"
                          >
                            <Trash2 size={14} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </div>
      <p className="shrink-0 border-t border-zinc-800 px-3 py-2 text-[11px] leading-relaxed text-zinc-500">
        点击组件后在右侧编辑属性，修改会实时同步到预览与 JSON。
      </p>
    </div>
  );
}
