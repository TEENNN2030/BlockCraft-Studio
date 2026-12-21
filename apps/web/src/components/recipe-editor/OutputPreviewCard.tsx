import type { ShapedRecipe, ShapelessRecipe } from "@mc-studio/bedrock";
import { ArrowRight } from "lucide-react";
import { MaterialBadge } from "./MaterialBadge.js";
import { MaterialIcon } from "./MaterialIcon.js";
import { type ProjectMaterial, classifyMaterial } from "./recipeEditorUtils.js";

interface Props {
  recipe: ShapedRecipe | ShapelessRecipe;
  projectMap: ReadonlyMap<string, ProjectMaterial>;
  active: boolean;
  highlight: string | null;
  onSelect: () => void;
}

export function OutputPreviewCard({ recipe, projectMap, active, highlight, onSelect }: Props) {
  const status = recipe.output ? classifyMaterial(recipe.output, projectMap) : undefined;
  return (
    <section
      aria-label="配方产物"
      data-recipe-output-preview
      className={`min-w-0 rounded-xl border p-3 sm:p-4 ${
        active ? "border-emerald-400 bg-emerald-400/5 ring-1 ring-emerald-400/50" : "border-zinc-800 bg-zinc-900/60"
      } ${highlight === "output" ? "ring-2 ring-amber-300" : ""}`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-zinc-100">产物（输出）</h2>
        <span className="text-[11px] text-zinc-500">点击卡片后，在右侧选择器更换产物</span>
      </div>
      <button
        type="button"
        aria-label={`产物：${status ? `${status.name} ${recipe.output}` : "尚未选择"} × ${recipe.count}`}
        aria-pressed={active}
        className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-left hover:border-zinc-600"
        onClick={onSelect}
      >
        {status ? (
          <>
            <MaterialIcon status={status} size="lg" />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-medium text-zinc-100">{status.name}</span>
                <MaterialBadge status={status} />
              </span>
              <code className="mt-0.5 block truncate text-xs text-zinc-400">{recipe.output}</code>
              <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                {status.description}
              </span>
            </span>
            <span
              className="shrink-0 rounded-lg bg-emerald-400/10 px-2.5 py-1 font-mono text-sm text-emerald-200"
              data-output-preview-count
            >
              × {recipe.count}
            </span>
          </>
        ) : (
          <>
            <ArrowRight size={18} className="shrink-0 text-zinc-500" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-sm text-zinc-400">尚未选择产物</span>
          </>
        )}
      </button>
    </section>
  );
}
