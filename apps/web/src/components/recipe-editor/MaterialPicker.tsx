import {
  RECIPE_MATERIAL_CATEGORY_LABELS,
  RECIPE_MATERIAL_CATEGORY_ORDER,
  getRecipeMaterial,
  recipeItemId,
} from "@mc-studio/bedrock";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { MaterialBadge } from "./MaterialBadge.js";
import { MaterialIcon } from "./MaterialIcon.js";
import {
  type MaterialFilter,
  type ProjectMaterial,
  classifyMaterial,
  filterMaterials,
} from "./recipeEditorUtils.js";

interface Props {
  projectList: ProjectMaterial[];
  projectMap: ReadonlyMap<string, ProjectMaterial>;
  activeLabel: string;
  onPick: (id: string) => void;
}

export function MaterialPicker({ projectList, projectMap, activeLabel, onPick }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MaterialFilter>("all");
  const [customId, setCustomId] = useState("");

  const filtered = useMemo(
    () => filterMaterials(projectList, query, filter),
    [projectList, query, filter],
  );
  const customStatus = useMemo(
    () => classifyMaterial(customId, projectMap),
    [customId, projectMap],
  );
  const searchId = query.trim();
  const searchFallback =
    searchId.includes(":") &&
    recipeItemId.test(searchId) &&
    !projectMap.has(searchId) &&
    !getRecipeMaterial(searchId)
      ? classifyMaterial(searchId, projectMap)
      : null;
  const hasResults = filtered.project.length > 0 || filtered.vanilla.length > 0;

  return (
    <div className="flex flex-col gap-2" data-material-picker>
      <div className="text-xs text-zinc-400">
        点击材料填入：
        <span className="font-medium text-emerald-300" data-active-target-label>
          {activeLabel}
        </span>
      </div>
      <label className="relative block">
        <Search
          size={15}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="搜索材料"
          autoCapitalize="off"
          spellCheck={false}
          className="control w-full pl-9"
          placeholder="搜索名称或 ID，如 钻石 / diamond"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <select
        aria-label="材料分类"
        className="control w-full"
        value={filter}
        onChange={(event) => setFilter(event.target.value as MaterialFilter)}
      >
        <option value="all">全部来源</option>
        <option value="project">项目物品</option>
        {RECIPE_MATERIAL_CATEGORY_ORDER.map((category) => (
          <option key={category} value={category}>
            {RECIPE_MATERIAL_CATEGORY_LABELS[category]}
          </option>
        ))}
      </select>

      <div
        className="max-h-64 min-h-0 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950/50 p-1.5"
        data-material-list
      >
        {filtered.project.length > 0 && (
          <p className="px-1.5 py-1 text-[11px] font-medium text-emerald-300/80">
            项目物品（{filtered.project.length}）
          </p>
        )}
        {filtered.project.map((item) => {
          const status = classifyMaterial(item.id, projectMap);
          return (
            <button
              key={item.id}
              type="button"
              data-material-id={item.id}
              data-material-group="project"
              aria-label={`选择 ${status.name} ${item.id}`}
              className="flex w-full min-w-0 items-center gap-2 rounded-lg p-1.5 text-left hover:bg-zinc-800"
              onClick={() => onPick(item.id)}
            >
              <MaterialIcon status={status} size="md" />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm text-zinc-100">{status.name}</span>
                  <MaterialBadge status={status} />
                </span>
                <code className="block truncate text-[11px] text-zinc-400">{item.id}</code>
              </span>
            </button>
          );
        })}

        {filtered.vanilla.length > 0 && (
          <p className="px-1.5 py-1 text-[11px] font-medium text-sky-300/80">
            已知原版材料（{filtered.vanilla.length}）
          </p>
        )}
        {filtered.vanilla.map((item) => {
          const status = classifyMaterial(item.id, projectMap);
          return (
            <button
              key={item.id}
              type="button"
              data-material-id={item.id}
              data-material-group="vanilla"
              aria-label={`选择 ${status.name} ${item.id}`}
              title={status.description}
              className="flex w-full min-w-0 items-center gap-2 rounded-lg p-1.5 text-left hover:bg-zinc-800"
              onClick={() => onPick(item.id)}
            >
              <MaterialIcon status={status} size="md" />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm text-zinc-100">{status.name}</span>
                  <span className="shrink-0 text-[10px] text-zinc-500">
                    {status.categoryLabel}
                  </span>
                </span>
                <code className="block truncate text-[11px] text-zinc-400">{item.id}</code>
              </span>
            </button>
          );
        })}

        {searchFallback && (
          <button
            type="button"
            data-material-id={searchFallback.id}
            data-material-group="custom"
            className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/5 p-1.5 text-left hover:bg-amber-400/10"
            onClick={() => onPick(searchFallback.id)}
          >
            <MaterialIcon status={searchFallback} size="md" />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm text-zinc-100">{searchFallback.name}</span>
                <MaterialBadge status={searchFallback} />
              </span>
              <code className="block truncate text-[11px] text-zinc-400">{searchFallback.id}</code>
            </span>
            <Plus size={14} className="shrink-0 text-amber-200" aria-hidden="true" />
          </button>
        )}

        {!hasResults && !searchFallback && (
          <p className="p-2 text-xs leading-relaxed text-zinc-400">
            没有匹配项。可调整搜索词或分类，或在下方输入自定义物品 ID。
          </p>
        )}
      </div>

      <div className="space-y-1.5 border-t border-zinc-800 pt-2">
        <label className="grid gap-1 text-xs text-zinc-400">
          自定义 / 外部物品 ID
          <input
            aria-label="自定义物品 ID"
            autoCapitalize="off"
            spellCheck={false}
            className="control w-full font-mono"
            placeholder="命名空间:物品ID，例如 myteam:ruby_sword"
            value={customId}
            onChange={(event) => setCustomId(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && customStatus.valid) {
                onPick(customStatus.id);
              }
            }}
          />
        </label>
        {customId.trim() && (
          <div
            className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2"
            data-custom-id-status={customStatus.source}
          >
            <div className="flex min-w-0 items-center gap-2">
              <MaterialIcon status={customStatus} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-zinc-200">
                  {customStatus.name}
                </span>
                <code className="block truncate text-[11px] text-zinc-400">{customStatus.id}</code>
              </span>
              <MaterialBadge status={customStatus} />
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">{customStatus.description}</p>
          </div>
        )}
        <button
          type="button"
          className="action primary w-full"
          disabled={!customStatus.valid}
          onClick={() => onPick(customStatus.id)}
        >
          <Plus size={15} />
          使用此 ID
        </button>
      </div>
    </div>
  );
}
