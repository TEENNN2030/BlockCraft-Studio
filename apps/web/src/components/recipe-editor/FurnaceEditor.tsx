import type { FurnaceRecipe } from "@mc-studio/bedrock";
import { Flame, Plus } from "lucide-react";
import { MaterialIcon } from "./MaterialIcon.js";
import {
  type ProjectMaterial,
  type RecipeFocusTarget,
  classifyMaterial,
  stationLabel,
} from "./recipeEditorUtils.js";

interface Props {
  recipe: FurnaceRecipe;
  projectMap: ReadonlyMap<string, ProjectMaterial>;
  activeTarget: RecipeFocusTarget;
  highlight: string | null;
  onSelectInput: () => void;
  onSelectOutput: () => void;
}

export function FurnaceEditor({
  recipe,
  projectMap,
  activeTarget,
  highlight,
  onSelectInput,
  onSelectOutput,
}: Props) {
  const inputStatus = recipe.input ? classifyMaterial(recipe.input, projectMap) : undefined;
  const outputStatus = recipe.output ? classifyMaterial(recipe.output, projectMap) : undefined;
  const inputActive = activeTarget.type === "input";
  const outputActive = activeTarget.type === "output";
  return (
    <section
      aria-label="熔炼配方结构"
      data-furnace-editor
      className="min-w-0 space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-zinc-100">熔炼结构</h2>
        <span className="text-[11px] text-zinc-500">单个原料 → 单个产物</span>
      </div>

      <div className="flex flex-wrap items-stretch justify-center gap-3 sm:flex-nowrap sm:gap-5">
        <div className="min-w-0 flex-1 basis-40">
          <p className="mb-1 text-center text-xs text-zinc-400">熔炼原料</p>
          <button
            type="button"
            aria-label={`熔炼原料：${inputStatus ? `${inputStatus.name} ${recipe.input}` : "空"}`}
            aria-pressed={inputActive}
            data-recipe-input
            className={`flex min-h-28 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition-colors ${
              recipe.input
                ? "border-zinc-700 bg-zinc-900 hover:border-zinc-400"
                : "border-dashed border-zinc-700 bg-zinc-950/60 text-zinc-500 hover:border-zinc-500"
            } ${inputActive ? "border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/60" : ""} ${
              highlight === "input" ? "ring-2 ring-amber-300" : ""
            }`}
            onClick={onSelectInput}
          >
            {inputStatus ? (
              <>
                <MaterialIcon status={inputStatus} size="lg" />
                <span className="max-w-full truncate text-xs text-zinc-100">
                  {inputStatus.name}
                </span>
                <code className="max-w-full truncate text-[10px] text-zinc-400">
                  {recipe.input}
                </code>
              </>
            ) : (
              <>
                <Plus size={18} aria-hidden="true" />
                <span className="text-xs">选择原料</span>
              </>
            )}
          </button>
        </div>

        <div className="flex shrink-0 flex-col items-center justify-center gap-1 text-orange-300">
          <Flame size={28} aria-hidden="true" />
          <span className="text-[10px] text-zinc-500">烧炼</span>
        </div>

        <div className="min-w-0 flex-1 basis-40">
          <p className="mb-1 text-center text-xs text-zinc-400">熔炼产物</p>
          <button
            type="button"
            aria-label={`熔炼产物：${outputStatus ? `${outputStatus.name} ${recipe.output}` : "空"}`}
            aria-pressed={outputActive}
            data-recipe-output
            className={`flex min-h-28 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition-colors ${
              recipe.output
                ? "border-emerald-600/60 bg-zinc-900 hover:border-emerald-400"
                : "border-dashed border-zinc-700 bg-zinc-950/60 text-zinc-500 hover:border-zinc-500"
            } ${outputActive ? "border-emerald-400 bg-emerald-400/10 ring-1 ring-emerald-400/60" : ""} ${
              highlight === "output" ? "ring-2 ring-amber-300" : ""
            }`}
            onClick={onSelectOutput}
          >
            {outputStatus ? (
              <>
                <MaterialIcon status={outputStatus} size="lg" />
                <span className="max-w-full truncate text-xs text-zinc-100">
                  {outputStatus.name}
                </span>
                <code className="max-w-full truncate text-[10px] text-zinc-400">
                  {recipe.output}
                </code>
                <span className="text-[10px] text-zinc-500">固定产出 1 个</span>
              </>
            ) : (
              <>
                <Plus size={18} aria-hidden="true" />
                <span className="text-xs">选择产物</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-zinc-400">
        <span>当前设备：</span>
        {recipe.stations.length ? (
          recipe.stations.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-orange-400/30 bg-orange-400/10 px-2 py-0.5 text-orange-200"
            >
              {stationLabel(tag)}
            </span>
          ))
        ) : (
          <span className="text-amber-300">尚未选择熔炼设备</span>
        )}
      </div>
      <p className="text-center text-[11px] leading-relaxed text-zinc-500">
        Bedrock 熔炼配方不包含自定义熔炼时间字段（熔炼速度由燃料决定），设备标签在右侧属性面板中编辑。
      </p>
    </section>
  );
}
