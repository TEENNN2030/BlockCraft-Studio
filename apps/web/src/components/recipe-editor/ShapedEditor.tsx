import type { ShapedRecipe } from "@mc-studio/bedrock";
import { Eraser, Plus, X } from "lucide-react";
import { MaterialIcon } from "./MaterialIcon.js";
import {
  type GridSize,
  type ProjectMaterial,
  type RecipeFocusTarget,
  type ShapedPreview,
  classifyMaterial,
  gridIndices,
  slotPosition,
} from "./recipeEditorUtils.js";

interface Props {
  recipe: ShapedRecipe;
  gridSize: GridSize;
  pattern: ShapedPreview;
  projectMap: ReadonlyMap<string, ProjectMaterial>;
  activeTarget: RecipeFocusTarget;
  highlight: string | null;
  onSelectCell: (index: number) => void;
  onClearCell: (index: number) => void;
  onGridSizeChange: (size: GridSize) => void;
  onClearAll: () => void;
}

const GRID_MAX_WIDTH: Record<GridSize, string> = {
  1: "max-w-[7rem]",
  2: "max-w-[13rem]",
  3: "max-w-[19rem]",
};

export function ShapedEditor({
  recipe,
  gridSize,
  pattern,
  projectMap,
  activeTarget,
  highlight,
  onSelectCell,
  onClearCell,
  onGridSizeChange,
  onClearAll,
}: Props) {
  const indices = gridIndices(gridSize);
  const hasItems = recipe.slots.some(Boolean);
  return (
    <section
      aria-label="有序合成网格"
      data-shaped-editor
      className="min-w-0 space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-medium text-zinc-100">合成网格</h2>
          <fieldset
            aria-label="合成网格尺寸"
            className="m-0 flex min-w-0 gap-1 rounded-lg border-0 bg-zinc-950 p-0.5"
          >
            {([1, 2, 3] as GridSize[]).map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={gridSize === size}
                data-grid-size-option={size}
                className="action min-h-8 min-w-0 px-2 text-xs"
                onClick={() => onGridSizeChange(size)}
              >
                {size}×{size}
              </button>
            ))}
          </fieldset>
        </div>
        <button
          type="button"
          className="action min-h-8 px-2 text-xs"
          disabled={!hasItems}
          onClick={onClearAll}
        >
          <Eraser size={14} />
          清空网格
        </button>
      </div>

      {/* biome-ignore lint/a11y/useSemanticElements: the Minecraft crafting grid is an interactive 2D slot widget, not tabular data */}
      <div
        role="grid"
        aria-label="合成网格"
        aria-rowcount={gridSize}
        aria-colcount={gridSize}
        data-shaped-grid
        data-grid-size={gridSize}
        className={`mx-auto grid w-full ${GRID_MAX_WIDTH[gridSize]} gap-2 rounded-xl ${
          highlight === "grid" ? "ring-2 ring-amber-300" : ""
        }`}
        style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
      >
        {indices.map((index) => {
          const item = recipe.slots[index] ?? "";
          const status = item ? classifyMaterial(item, projectMap) : undefined;
          const { row, col } = slotPosition(index);
          const active = activeTarget.type === "cell" && activeTarget.index === index;
          const highlighted = highlight === `cell:${index}`;
          return (
            // biome-ignore lint/a11y/useFocusableInteractive: keyboard focus stays on the inner cell button
            // biome-ignore lint/a11y/useSemanticElements: cells wrap interactive slot buttons inside the custom grid widget
            <div key={index} role="gridcell" className="relative min-w-0" data-recipe-cell={index} data-cell-state={item ? status?.source : "empty"}>
              <button
                type="button"
                aria-label={`材料格 第${row}行第${col}列：${item && status ? `${status.name} ${item}` : "空"}`}
                aria-pressed={active}
                data-recipe-cell-button={index}
                className={`flex aspect-square w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl border p-1 text-center transition-colors ${
                  item
                    ? "border-zinc-700 bg-zinc-900 hover:border-zinc-400"
                    : "border-dashed border-zinc-700 bg-zinc-950/60 text-zinc-500 hover:border-zinc-500"
                } ${active ? "border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/60" : ""} ${
                  highlighted ? "ring-2 ring-amber-300" : ""
                }`}
                onClick={() => onSelectCell(index)}
              >
                {item && status ? (
                  <>
                    <MaterialIcon status={status} size={gridSize === 3 ? "md" : "lg"} />
                    <span className="max-w-full truncate text-[11px] text-zinc-200">
                      {status.name}
                    </span>
                    <code className="hidden max-w-full truncate text-[10px] text-zinc-500 sm:block">
                      {status.shortId}
                    </code>
                  </>
                ) : (
                  <>
                    <Plus size={16} aria-hidden="true" />
                    <span className="text-[11px]">空</span>
                  </>
                )}
              </button>
              {item && (
                <button
                  type="button"
                  aria-label={`清空材料格 第${row}行第${col}列`}
                  title="清空此格"
                  className="absolute -top-1.5 -right-1.5 hidden min-h-0 min-w-0 place-items-center rounded-full border border-zinc-600 bg-zinc-900 p-1 text-zinc-300 hover:bg-red-600 hover:text-white sm:grid"
                  onClick={(event) => {
                    event.stopPropagation();
                    onClearCell(index);
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div
        className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
        data-shaped-pattern
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
          <span className="font-medium text-zinc-300">pattern</span>
          <code className="min-w-0 break-all text-emerald-200" data-pattern-json>
            {JSON.stringify(pattern.pattern)}
          </code>
        </div>
        <div className="space-y-1" data-key-map>
          {Object.keys(pattern.key).length === 0 ? (
            <p className="text-xs text-zinc-500">尚未放置材料，key 为空。</p>
          ) : (
            Object.entries(pattern.key).map(([symbol, entry]) => {
              const status = classifyMaterial(entry.item, projectMap);
              return (
                <div
                  key={symbol}
                  className="flex min-w-0 items-center gap-2 text-xs"
                  data-key-symbol={symbol}
                  data-key-item={entry.item}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded bg-emerald-400/15 font-mono text-emerald-200">
                    {symbol}
                  </span>
                  <span className="shrink-0 text-zinc-500">→</span>
                  <MaterialIcon status={status} size="xs" />
                  <span className="min-w-0 flex-1 truncate text-zinc-200">{status.name}</span>
                  <code className="min-w-0 max-w-[45%] truncate text-zinc-500">{entry.item}</code>
                </div>
              );
            })
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          pattern 与 key 由网格自动生成并保持一一对应；替换或删除材料后不会残留旧 key。
        </p>
      </div>
    </section>
  );
}
