import type { RecipeKind } from "@mc-studio/bedrock";
import { Flame, Grid3X3, Shuffle } from "lucide-react";
import type { ComponentType } from "react";
import { RECIPE_KIND_LABELS } from "./recipeEditorUtils.js";

export const recipeKindIcons: Record<
  RecipeKind,
  ComponentType<{ size?: number; className?: string }>
> = {
  shaped: Grid3X3,
  shapeless: Shuffle,
  furnace: Flame,
};

export function TypeSwitch({
  kind,
  onChange,
}: {
  kind: RecipeKind;
  onChange: (kind: RecipeKind) => void;
}) {
  return (
    <fieldset
      aria-label="配方类型"
      data-recipe-type-switch
      className="m-0 flex min-w-0 gap-1 rounded-xl border-0 bg-zinc-950 p-1"
    >
      {(Object.keys(RECIPE_KIND_LABELS) as RecipeKind[]).map((entry) => {
        const Icon = recipeKindIcons[entry];
        return (
          <button
            key={entry}
            type="button"
            aria-pressed={kind === entry}
            data-recipe-type={entry}
            className="action min-h-9 flex-1 gap-1 px-2 text-xs sm:text-sm"
            onClick={() => {
              if (kind !== entry) onChange(entry);
            }}
          >
            <Icon size={16} />
            {RECIPE_KIND_LABELS[entry]}
          </button>
        );
      })}
    </fieldset>
  );
}
