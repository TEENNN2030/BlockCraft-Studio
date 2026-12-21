import type { ShapelessRecipe } from "@mc-studio/bedrock";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { MaterialIcon } from "./MaterialIcon.js";
import {
  type ProjectMaterial,
  type RecipeFocusTarget,
  classifyMaterial,
  shapelessStats,
} from "./recipeEditorUtils.js";

interface Props {
  recipe: ShapelessRecipe;
  projectMap: ReadonlyMap<string, ProjectMaterial>;
  activeTarget: RecipeFocusTarget;
  highlight: string | null;
  onSelectIngredient: (index: number) => void;
  onAddIngredient: () => void;
  onRemoveIngredient: (index: number) => void;
  onMoveIngredient: (index: number, direction: -1 | 1) => void;
  onSetIngredientCount: (index: number, count: number | undefined) => void;
}

export function ShapelessEditor({
  recipe,
  projectMap,
  activeTarget,
  highlight,
  onSelectIngredient,
  onAddIngredient,
  onRemoveIngredient,
  onMoveIngredient,
  onSetIngredientCount,
}: Props) {
  const stats = shapelessStats(recipe.ingredients, recipe.count);
  return (
    <section
      aria-label="无序合成材料列表"
      data-shapeless-editor
      className="min-w-0 space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-zinc-100">材料槽列表</h2>
          <p className="text-[11px] text-zinc-500">
            顺序仅表示列表显示顺序，不改变无序合成的含义。
          </p>
        </div>
        <button
          type="button"
          className="action min-h-9 px-3 text-xs"
          data-add-ingredient
          onClick={onAddIngredient}
        >
          <Plus size={15} />
          添加材料
        </button>
      </div>

      {recipe.ingredients.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/50 px-4 py-8 text-center text-xs text-zinc-400"
          data-shapeless-empty
        >
          <p>还没有材料。</p>
          <p>点击「添加材料」后从右侧选择器挑选，或直接点击右侧材料自动添加为第 1 项。</p>
        </div>
      ) : (
        <ol
          className="space-y-2"
          aria-label="无序材料列表"
          data-ingredient-list
          data-highlighted={highlight === "ingredients" ? "true" : undefined}
        >
          {recipe.ingredients.map((ingredient, index) => {
            const item = ingredient.item;
            const status = item ? classifyMaterial(item, projectMap) : undefined;
            const active = activeTarget.type === "ingredient" && activeTarget.index === index;
            const highlighted =
              highlight === `ingredient:${index}` || highlight === "ingredients";
            const count = ingredient.count ?? 1;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: ingredient rows are positional slots that can be reordered
              <li key={`ingredient-${index}`} className={`flex min-w-0 flex-wrap items-center gap-2 rounded-xl border p-2 sm:flex-nowrap ${
                  active
                    ? "border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/60"
                    : "border-zinc-800 bg-zinc-950/60"
                } ${highlighted ? "ring-2 ring-amber-300" : ""}`}
                data-ingredient-index={index}
                data-ingredient-state={item ? status?.source : "empty"}
              >
                <button
                  type="button"
                  aria-label={`材料 ${index + 1}：${item && status ? `${status.name} ${item}` : "未选择材料"}`}
                  aria-pressed={active}
                  data-ingredient-button={index}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left hover:bg-zinc-800/60"
                  onClick={() => onSelectIngredient(index)}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-zinc-800 text-[11px] text-zinc-300">
                    {index + 1}
                  </span>
                  {item && status ? (
                    <MaterialIcon status={status} size="md" />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-dashed border-zinc-700 text-zinc-500">
                      <Plus size={15} aria-hidden="true" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-100">
                      {item && status ? status.name : "未选择材料"}
                    </span>
                    <code className="block truncate text-[11px] text-zinc-400">
                      {item || "点击后从材料选择器挑选"}
                    </code>
                  </span>
                </button>
                <label className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-400">
                  <span className="hidden sm:inline">数量</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    step={1}
                    aria-label={`材料 ${index + 1} 数量`}
                    data-ingredient-count={index}
                    className="control w-16 px-2 py-1 text-center"
                    value={count}
                    onChange={(event) => {
                      const raw = event.target.value;
                      const parsed = raw === "" ? 0 : Number(raw);
                      const value = Number.isFinite(parsed) ? parsed : 0;
                      onSetIngredientCount(index, value === 1 ? undefined : value);
                    }}
                  />
                </label>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`上移材料 ${index + 1}`}
                    title="上移"
                    className="action min-h-9 min-w-9 px-1 disabled:opacity-30"
                    disabled={index === 0}
                    onClick={() => onMoveIngredient(index, -1)}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={`下移材料 ${index + 1}`}
                    title="下移"
                    className="action min-h-9 min-w-9 px-1 disabled:opacity-30"
                    disabled={index === recipe.ingredients.length - 1}
                    onClick={() => onMoveIngredient(index, 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={`删除材料 ${index + 1}`}
                    title="删除材料"
                    className="action danger min-h-9 min-w-9 px-1"
                    onClick={() => onRemoveIngredient(index)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <dl
        className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-center text-xs"
        data-shapeless-stats
      >
        <div className="min-w-0">
          <dt className="text-zinc-500">输入材料数量</dt>
          <dd className="text-base font-semibold text-zinc-100" data-stat="input-total">
            {stats.totalInput}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-zinc-500">材料种类数量</dt>
          <dd className="text-base font-semibold text-zinc-100" data-stat="distinct">
            {stats.distinct}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-zinc-500">配方输出数量</dt>
          <dd className="text-base font-semibold text-zinc-100" data-stat="output-count">
            {stats.outputCount}
          </dd>
        </div>
      </dl>
    </section>
  );
}
