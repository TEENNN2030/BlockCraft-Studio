import {
  type Recipe,
  type RecipeKind,
  type RecipeKindChangePlan,
  type ValidationIssue,
  emptyRecipe,
  planRecipeKindChange,
  readRecipe,
  recipeDocument,
  recipeItemId,
} from "@mc-studio/bedrock";
import { ArrowLeft, Code2, FileJson, Plus, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { FurnaceEditor } from "./recipe-editor/FurnaceEditor.js";
import { MaterialBadge } from "./recipe-editor/MaterialBadge.js";
import { MaterialIcon } from "./recipe-editor/MaterialIcon.js";
import { MaterialPicker } from "./recipe-editor/MaterialPicker.js";
import { OutputPreviewCard } from "./recipe-editor/OutputPreviewCard.js";
import { RecipeIssues } from "./recipe-editor/RecipeIssues.js";
import { ShapedEditor } from "./recipe-editor/ShapedEditor.js";
import { ShapelessEditor } from "./recipe-editor/ShapelessEditor.js";
import { TypeSwitch, recipeKindIcons } from "./recipe-editor/TypeSwitch.js";
import {
  FURNACE_STATIONS,
  type GridSize,
  RECIPE_KIND_LABELS,
  type RecipeFocusTarget,
  autoRecipeIdentifier,
  classifyMaterial,
  collectProjectMaterials,
  deriveGridSize,
  gridIndices,
  gridSizeChange,
  indexProjectMaterials,
  issueFocusTarget,
  listPreservedFields,
  shapedPreview,
  slotLabel,
  slotPosition,
  stationLabel,
  validateRecipeDraft,
} from "./recipe-editor/recipeEditorUtils.js";

export const types = {
  shaped: { label: RECIPE_KIND_LABELS.shaped, icon: recipeKindIcons.shaped },
  shapeless: { label: RECIPE_KIND_LABELS.shapeless, icon: recipeKindIcons.shapeless },
  furnace: { label: RECIPE_KIND_LABELS.furnace, icon: recipeKindIcons.furnace },
};

type PickTarget = Extract<
  RecipeFocusTarget,
  { type: "cell" | "ingredient" | "ingredients" | "input" | "output" }
>;

function isNarrowViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
}

function firstEmptySlot(slots: string[]): number {
  const index = slots.findIndex((item) => !item);
  return index >= 0 ? index : 0;
}

function defaultTarget(recipe: Recipe): PickTarget {
  if (recipe.kind === "shaped") return { type: "cell", index: firstEmptySlot(recipe.slots) };
  if (recipe.kind === "shapeless") {
    return recipe.ingredients.length > 0
      ? { type: "ingredient", index: 0 }
      : { type: "ingredients" };
  }
  return { type: "input" };
}

interface PendingGridChange {
  size: GridSize;
  nextSlots: string[];
  cleared: Array<{ index: number; item: string }>;
}

interface Props {
  initial?: Recipe;
  path?: string;
  output?: string;
  /** Recipe files shown in the workspace navigation sidebar. */
  paths?: string[];
  /** Workspace renders inline; panel renders inside the legacy modal shell. */
  variant?: "workspace" | "panel";
  onClose: () => void;
  onSaved: () => void;
  onSelectFile?: (path: string) => void;
  onNew?: () => void;
  onOpenJson?: (path: string) => void;
}

export function RecipeEditor({
  initial,
  path,
  output,
  paths = [],
  variant,
  onClose,
  onSaved,
  onSelectFile,
  onNew,
  onOpenJson,
}: Props) {
  const { namespace, snapshot, saveRecipe, saveStatus } = useProjectStore();
  const mode = variant ?? (output ? "panel" : "workspace");
  const file = path ? snapshot.files[path] : undefined;
  const originalRaw = file?.kind === "text" ? file.content : undefined;

  const [draft, setDraft] = useState<Recipe>(() => initial ?? emptyRecipe(namespace, output));
  const [baseline, setBaseline] = useState<Recipe>(() => initial ?? emptyRecipe(namespace, output));
  const [gridSize, setGridSize] = useState<GridSize>(() =>
    deriveGridSize(draft.kind === "shaped" ? draft.slots : [], 3),
  );
  const [activeTarget, setActiveTarget] = useState<PickTarget>(() => defaultTarget(draft));
  const [highlight, setHighlight] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [showJson, setShowJson] = useState(false);
  const [mobileTab, setMobileTab] = useState<"structure" | "inspector">("structure");
  const [past, setPast] = useState<Recipe[]>([]);
  const [future, setFuture] = useState<Recipe[]>([]);
  const [pendingKind, setPendingKind] = useState<RecipeKindChangePlan | null>(null);
  const [pendingGrid, setPendingGrid] = useState<PendingGridChange | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const identifierRef = useRef<HTMLInputElement>(null);
  const countRef = useRef<HTMLInputElement>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const projectList = useMemo(() => collectProjectMaterials(snapshot), [snapshot]);
  const projectMap = useMemo(() => indexProjectMaterials(projectList), [projectList]);

  const validation = useMemo(
    () => validateRecipeDraft(snapshot, path ?? null, draft),
    [snapshot, path, draft],
  );

  const draftDocument = useMemo(() => {
    try {
      return recipeDocument(draft, originalRaw, { allowTypeChange: true });
    } catch {
      return null;
    }
  }, [draft, originalRaw]);
  const jsonText = draftDocument ? JSON.stringify(draftDocument, null, 2) : "";

  const pattern = useMemo(
    () => (draft.kind === "shaped" ? shapedPreview(draft, originalRaw) : null),
    [draft, originalRaw],
  );

  const preserved = useMemo(
    () => listPreservedFields(originalRaw, draft.kind),
    [originalRaw, draft.kind],
  );
  const preservedCount =
    preserved.topLevel.length + preserved.body.length + preserved.description.length;

  const entries = useMemo(
    () =>
      paths.map((entryPath) => {
        const entryFile = snapshot.files[entryPath];
        try {
          return {
            path: entryPath,
            recipe: readRecipe(entryFile?.kind === "text" ? entryFile.content : ""),
            error: "",
          };
        } catch (err) {
          return {
            path: entryPath,
            recipe: undefined,
            error: err instanceof Error ? err.message : "请使用 JSON 编辑。",
          };
        }
      }),
    [paths, snapshot],
  );

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  function reveal(selector: string) {
    rootRef.current?.querySelector(selector)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function applyDraft(
    next: Recipe,
    options?: { notice?: string; resetGrid?: boolean; resetTarget?: boolean },
  ) {
    setPast((items) => [...items.slice(-49), draft]);
    setFuture([]);
    setDraft(next);
    setError("");
    setHighlight(null);
    setNotice(options?.notice ?? "");
    if (options?.resetGrid) {
      setGridSize(deriveGridSize(next.kind === "shaped" ? next.slots : [], 3));
    }
    if (options?.resetTarget) setActiveTarget(defaultTarget(next));
  }

  function restoreDraft(next: Recipe, message: string) {
    setDraft(next);
    setError("");
    setHighlight(null);
    setNotice(message);
    setGridSize(deriveGridSize(next.kind === "shaped" ? next.slots : [], 3));
    setActiveTarget(defaultTarget(next));
  }

  function undoDraft() {
    const previous = past.at(-1);
    if (!previous) return;
    setFuture((items) => [draft, ...items].slice(0, 50));
    setPast((items) => items.slice(0, -1));
    restoreDraft(previous, "已撤销上一步修改");
  }

  function redoDraft() {
    const next = future[0];
    if (!next) return;
    setPast((items) => [...items.slice(-49), draft]);
    setFuture((items) => items.slice(1));
    restoreDraft(next, "已重做修改");
  }

  function requestKindChange(nextKind: RecipeKind) {
    if (nextKind === draft.kind) return;
    const plan = planRecipeKindChange(draft, nextKind, originalRaw);
    if (plan.requiresConfirmation) {
      setPendingKind(plan);
      return;
    }
    applyKindPlan(plan);
  }

  function applyKindPlan(plan: RecipeKindChangePlan) {
    const label = RECIPE_KIND_LABELS[plan.next.kind];
    const detail = plan.changes.length ? `：${plan.changes.join("；")}` : "";
    applyDraft(plan.next, {
      notice: `已切换为「${label}」${detail}`,
      resetGrid: true,
      resetTarget: true,
    });
    setPendingKind(null);
  }

  function updateShapedSlots(index: number, item: string) {
    if (draft.kind !== "shaped") return;
    const slots = draft.slots.slice();
    slots[index] = item;
    applyDraft({ ...draft, slots });
  }

  function setOutputId(id: string) {
    const previousAuto = autoRecipeIdentifier(namespace, draft.output);
    const auto =
      !draft.identifier || draft.identifier === `${namespace}:` || draft.identifier === previousAuto;
    applyDraft({
      ...draft,
      output: id,
      ...(auto && id ? { identifier: autoRecipeIdentifier(namespace, id) } : {}),
    });
  }

  function changeOutputText(value: string) {
    const auto = !draft.identifier || draft.identifier === `${namespace}:`;
    applyDraft({
      ...draft,
      output: value,
      ...(auto && recipeItemId.test(value)
        ? { identifier: autoRecipeIdentifier(namespace, value) }
        : {}),
    });
  }

  function handlePick(id: string) {
    if (draft.kind === "shaped") {
      if (activeTarget.type === "cell") {
        updateShapedSlots(activeTarget.index, id);
      } else if (activeTarget.type === "output") {
        setOutputId(id);
      } else {
        const index = firstEmptySlot(draft.slots);
        updateShapedSlots(index, id);
        setActiveTarget({ type: "cell", index });
      }
      if (isNarrowViewport()) setMobileTab("structure");
      return;
    }
    if (draft.kind === "shapeless") {
      if (activeTarget.type === "ingredient" && activeTarget.index < draft.ingredients.length) {
        const index = activeTarget.index;
        const ingredients = draft.ingredients.map((ingredient, i) =>
          i === index ? { ...ingredient, item: id } : ingredient,
        );
        applyDraft({ ...draft, ingredients });
      } else if (activeTarget.type === "output") {
        setOutputId(id);
      } else {
        applyDraft({ ...draft, ingredients: [...draft.ingredients, { item: id }] });
        setActiveTarget({ type: "ingredients" });
      }
      if (isNarrowViewport()) setMobileTab("structure");
      return;
    }
    if (activeTarget.type === "output") {
      setOutputId(id);
    } else {
      applyDraft({ ...draft, input: id });
      setActiveTarget({ type: "input" });
    }
    if (isNarrowViewport()) setMobileTab("structure");
  }

  function selectCell(index: number) {
    setActiveTarget({ type: "cell", index });
    setHighlight(null);
    if (isNarrowViewport()) setMobileTab("inspector");
  }

  function clearCell(index: number) {
    updateShapedSlots(index, "");
    if (activeTarget.type === "cell" && activeTarget.index === index) {
      setActiveTarget({ type: "cell", index });
    }
  }

  function clearGrid() {
    if (draft.kind !== "shaped") return;
    applyDraft({ ...draft, slots: Array(9).fill("") });
    setActiveTarget({ type: "cell", index: 0 });
  }

  function applyGridSize(size: GridSize, slots: string[]) {
    setGridSize(size);
    if (draft.kind === "shaped" && slots.some((item, index) => item !== draft.slots[index])) {
      applyDraft({ ...draft, slots });
    }
    const allowed = new Set(gridIndices(size));
    if (activeTarget.type === "cell" && !allowed.has(activeTarget.index)) {
      setActiveTarget({ type: "cell", index: firstEmptySlot(slots) });
    }
    setPendingGrid(null);
  }

  function changeGridSize(size: GridSize) {
    if (draft.kind !== "shaped" || size === gridSize) return;
    const { nextSlots, cleared } = gridSizeChange(draft.slots, size);
    if (cleared.length > 0) {
      setPendingGrid({ size, nextSlots, cleared });
      return;
    }
    applyGridSize(size, nextSlots);
  }

  function selectIngredient(index: number) {
    setActiveTarget({ type: "ingredient", index });
    setHighlight(null);
    if (isNarrowViewport()) setMobileTab("inspector");
  }

  function addIngredient() {
    if (draft.kind !== "shapeless") return;
    const index = draft.ingredients.length;
    applyDraft({ ...draft, ingredients: [...draft.ingredients, { item: "" }] });
    setActiveTarget({ type: "ingredient", index });
    if (isNarrowViewport()) setMobileTab("inspector");
  }

  function removeIngredient(index: number) {
    if (draft.kind !== "shapeless") return;
    const ingredients = draft.ingredients.filter((_, i) => i !== index);
    const remaining = ingredients.length;
    let nextTarget: PickTarget = activeTarget;
    if (activeTarget.type === "ingredient") {
      if (activeTarget.index > index) {
        nextTarget = { type: "ingredient", index: activeTarget.index - 1 };
      } else if (activeTarget.index === index) {
        nextTarget =
          remaining > 0
            ? { type: "ingredient", index: Math.min(index, remaining - 1) }
            : { type: "ingredients" };
      }
    }
    applyDraft({ ...draft, ingredients });
    setActiveTarget(nextTarget);
  }

  function moveIngredient(index: number, direction: -1 | 1) {
    if (draft.kind !== "shapeless") return;
    const target = index + direction;
    if (target < 0 || target >= draft.ingredients.length) return;
    const ingredients = draft.ingredients.slice();
    const moving = ingredients[index];
    const displaced = ingredients[target];
    if (!moving || !displaced) return;
    ingredients[index] = displaced;
    ingredients[target] = moving;
    applyDraft({ ...draft, ingredients });
    if (activeTarget.type === "ingredient") {
      if (activeTarget.index === index) setActiveTarget({ type: "ingredient", index: target });
      else if (activeTarget.index === target) setActiveTarget({ type: "ingredient", index });
    }
  }

  function setIngredientCount(index: number, count: number | undefined) {
    if (draft.kind !== "shapeless") return;
    const ingredients = draft.ingredients.map((ingredient, i) => {
      if (i !== index) return ingredient;
      return count === undefined
        ? { item: ingredient.item }
        : { item: ingredient.item, count };
    });
    applyDraft({ ...draft, ingredients });
  }

  function selectInput() {
    setActiveTarget({ type: "input" });
    setHighlight(null);
    if (isNarrowViewport()) setMobileTab("inspector");
  }

  function selectOutput() {
    setActiveTarget({ type: "output" });
    setHighlight(null);
    if (isNarrowViewport()) setMobileTab("inspector");
  }

  function toggleStation(tag: string) {
    if (draft.kind !== "furnace") return;
    const stations = draft.stations.includes(tag)
      ? draft.stations.filter((entry) => entry !== tag)
      : [...draft.stations, tag];
    applyDraft({ ...draft, stations });
  }

  function setCount(value: number) {
    if (draft.kind === "furnace") return;
    applyDraft({ ...draft, count: value });
  }

  function locate(issue: ValidationIssue) {
    const target = issueFocusTarget(issue, draft, draftDocument ?? undefined);
    if (!target) {
      setHighlight(null);
      return;
    }
    const narrow = isNarrowViewport();
    if (target.type === "identifier") {
      setHighlight("identifier");
      if (narrow) setMobileTab("structure");
      window.setTimeout(() => {
        identifierRef.current?.focus();
        identifierRef.current?.scrollIntoView({ block: "center" });
      }, 0);
      return;
    }
    if (target.type === "stations") {
      setHighlight("stations");
      setMobileTab("inspector");
      window.setTimeout(() => reveal("[data-station-editor]"), 0);
      return;
    }
    if (target.type === "count") {
      setHighlight("count");
      setMobileTab("inspector");
      window.setTimeout(() => {
        countRef.current?.focus();
        countRef.current?.scrollIntoView({ block: "center" });
      }, 0);
      return;
    }
    if (target.type === "output") {
      setActiveTarget({ type: "output" });
      setHighlight("output");
      if (narrow) setMobileTab("structure");
      window.setTimeout(
        () =>
          reveal(draft.kind === "furnace" ? "[data-recipe-output]" : "[data-recipe-output-preview]"),
        0,
      );
      return;
    }
    if (target.type === "input") {
      setActiveTarget({ type: "input" });
      setHighlight("input");
      if (narrow) setMobileTab("structure");
      window.setTimeout(() => reveal("[data-recipe-input]"), 0);
      return;
    }
    if (target.type === "cell") {
      const { row, col } = slotPosition(target.index);
      const needed = Math.max(row, col) as GridSize;
      if (needed > gridSize) setGridSize(needed);
      setActiveTarget({ type: "cell", index: target.index });
      setHighlight(`cell:${target.index}`);
      if (narrow) setMobileTab("structure");
      window.setTimeout(() => reveal(`[data-recipe-cell-button="${target.index}"]`), 0);
      return;
    }
    if (target.type === "ingredient") {
      setActiveTarget({ type: "ingredient", index: target.index });
      setHighlight(`ingredient:${target.index}`);
      if (narrow) setMobileTab("structure");
      window.setTimeout(() => reveal(`[data-ingredient-button="${target.index}"]`), 0);
      return;
    }
    if (target.type === "grid") {
      setHighlight("grid");
      if (narrow) setMobileTab("structure");
      window.setTimeout(() => reveal("[data-shaped-grid]"), 0);
      return;
    }
    setActiveTarget({ type: "ingredients" });
    setHighlight("ingredients");
    if (narrow) setMobileTab("structure");
    window.setTimeout(() => reveal("[data-ingredient-list], [data-shapeless-empty]"), 0);
  }

  function handleSave() {
    setError("");
    try {
      saveRecipe(draft, path, mode === "panel", {
        allowTypeChange: initial ? draft.kind !== initial.kind : false,
      });
      setBaseline(draft);
      setPast([]);
      setFuture([]);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function handleClose() {
    if (dirty && !window.confirm("要放弃未保存的配方修改吗？")) return;
    onClose();
  }

  function switchFile(entryPath: string, readable: boolean) {
    if (entryPath === path) return;
    if (dirty && !window.confirm("当前配方有未保存的修改，切换文件后将丢失。继续吗？")) return;
    if (readable) onSelectFile?.(entryPath);
    else onOpenJson?.(entryPath);
  }

  function startNew() {
    if (dirty && !window.confirm("当前配方有未保存的修改，新建配方后将丢失。继续吗？")) return;
    onNew?.();
  }

  const activeLabel = (() => {
    switch (activeTarget.type) {
      case "cell":
        return `材料格 ${slotLabel(activeTarget.index)}`;
      case "ingredient":
        return `材料 ${activeTarget.index + 1}`;
      case "ingredients":
        return draft.kind === "shapeless" ? "新材料（添加到列表末尾）" : "材料";
      case "input":
        return "熔炼原料";
      default:
        return "产物";
    }
  })();

  const outputMaterial = draft.output ? classifyMaterial(draft.output, projectMap) : undefined;

  const stationOptions =
    draft.kind === "furnace"
      ? [
          ...FURNACE_STATIONS.map((station) => station.id),
          ...draft.stations.filter((tag) => !FURNACE_STATIONS.some((station) => station.id === tag)),
        ]
      : [];

  const { counts } = validation;
  const validationLabel =
    counts.error > 0
      ? `${counts.error} 个错误`
      : counts.warning > 0
        ? `${counts.warning} 个警告`
        : "校验通过";
  const validationTone =
    counts.error > 0
      ? "border-red-400/40 bg-red-500/15 text-red-200"
      : counts.warning > 0
        ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
        : "border-emerald-400/40 bg-emerald-500/15 text-emerald-200";

  const saveLabel = dirty
    ? "未保存的更改"
    : !path
      ? "尚未保存"
      : saveStatus === "saved"
        ? "已保存"
        : saveStatus === "error"
          ? "保存失败"
          : "待保存";
  const saveTone = dirty
    ? "border-amber-400/40 bg-amber-400/10 text-amber-200"
    : saveStatus === "error"
      ? "border-red-400/40 bg-red-400/10 text-red-200"
      : "border-emerald-400/40 bg-emerald-400/10 text-emerald-200";

  const editor = (
    <div
      ref={rootRef}
      className={
        mode === "panel"
          ? "flex min-h-0 flex-1 flex-col bg-zinc-900"
          : "flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-950/40"
      }
      data-recipe-editor
      data-recipe-kind={draft.kind}
      data-recipe-path={path ?? ""}
      data-recipe-dirty={dirty ? "true" : "false"}
      data-recipe-mode={mode}
    >
      <header
        className="shrink-0 space-y-3 border-b border-zinc-800 bg-zinc-900/80 p-3 sm:p-4"
        data-recipe-header
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {mode === "workspace" && (
            <button
              type="button"
              className="action min-h-9 px-2 text-xs"
              aria-label="返回配方列表"
              data-recipe-back
              onClick={handleClose}
            >
              <ArrowLeft size={15} />
              配方列表
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold sm:text-lg" data-recipe-file-name>
              {path ? path.split("/").at(-1) : "新建配方"}
            </h1>
            <p className="truncate text-[11px] text-zinc-500" title={path}>
              {path ?? "保存后写入 BP/recipes/"} · {RECIPE_KIND_LABELS[draft.kind]}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] ${saveTone}`}
            data-recipe-save-status
          >
            {saveLabel}
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] ${validationTone}`}
            data-recipe-validation-status
            data-errors={counts.error}
            data-warnings={counts.warning}
          >
            {validationLabel}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 basis-56 gap-1 text-[11px] text-zinc-400">
            配方标识符
            <input
              ref={identifierRef}
              aria-label="配方 ID"
              data-recipe-identifier-input
              autoCapitalize="off"
              spellCheck={false}
              className={`control w-full font-mono text-xs ${
                highlight === "identifier" ? "ring-2 ring-amber-300" : ""
              }`}
              value={draft.identifier}
              onChange={(event) =>
                applyDraft({ ...draft, identifier: event.target.value.trim() })
              }
            />
          </label>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="action min-h-9 min-w-9 px-2"
              aria-label="撤销配方修改"
              title="撤销（编辑器内）"
              data-recipe-undo
              disabled={past.length === 0}
              onClick={undoDraft}
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              className="action min-h-9 min-w-9 px-2"
              aria-label="重做配方修改"
              title="重做（编辑器内）"
              data-recipe-redo
              disabled={future.length === 0}
              onClick={redoDraft}
            >
              <Redo2 size={15} />
            </button>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-64">
            <TypeSwitch kind={draft.kind} onChange={requestKindChange} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <button
              type="button"
              className="action min-h-9 px-2 text-xs"
              aria-expanded={showJson}
              data-toggle-json-preview
              onClick={() => setShowJson((value) => !value)}
            >
              <Code2 size={15} />
              JSON 预览
            </button>
            {path && onOpenJson && (
              <button
                type="button"
                className="action min-h-9 px-2 text-xs"
                data-open-json-editor
                onClick={() => {
                  if (
                    dirty &&
                    !window.confirm("当前配方有未保存的修改，跳转到 JSON 编辑将丢失这些修改。继续吗？")
                  ) {
                    return;
                  }
                  onOpenJson(path);
                }}
              >
                <FileJson size={15} />
                JSON 编辑
              </button>
            )}
            {mode === "panel" && (
              <button
                type="button"
                className="action min-h-9 px-2 text-xs"
                onClick={handleClose}
              >
                取消
              </button>
            )}
            <button
              type="button"
              className="action primary min-h-9 px-3 text-xs"
              data-recipe-save
              onClick={handleSave}
            >
              保存配方
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="break-all rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-200"
            data-recipe-save-error
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            className="rounded-lg border border-sky-400/25 bg-sky-400/5 px-3 py-2 text-xs text-sky-100"
            data-recipe-kind-notice
          >
            {notice}
          </p>
        )}
      </header>

      <div
        className="flex shrink-0 gap-1 border-b border-zinc-800 bg-zinc-950/60 p-1.5 lg:hidden"
        role="tablist"
        aria-label="配方编辑视图"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "structure"}
          data-mobile-tab="structure"
          className={`action min-h-9 flex-1 text-xs ${
            mobileTab === "structure" ? "bg-emerald-400/15 text-emerald-200" : ""
          }`}
          onClick={() => setMobileTab("structure")}
        >
          结构与校验
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "inspector"}
          data-mobile-tab="inspector"
          className={`action min-h-9 flex-1 text-xs ${
            mobileTab === "inspector" ? "bg-emerald-400/15 text-emerald-200" : ""
          }`}
          onClick={() => setMobileTab("inspector")}
        >
          材料与属性
        </button>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1">
        {mode === "workspace" && (
          <aside
            aria-label="配方文件列表"
            data-recipe-file-list
            className="hidden w-56 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950/40 xl:flex"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 p-3">
              <h2 className="text-xs font-medium text-zinc-300">配方文件（{paths.length}）</h2>
              <button
                type="button"
                className="action min-h-8 px-2 text-xs"
                data-recipe-new
                onClick={startNew}
              >
                <Plus size={14} />
                新建
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
              {entries.map((entry) => {
                const Icon = entry.recipe ? recipeKindIcons[entry.recipe.kind] : FileJson;
                const current = entry.path === path;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    data-recipe-file={entry.path}
                    data-recipe-file-kind={entry.recipe?.kind ?? "error"}
                    aria-current={current ? "true" : undefined}
                    className={`flex w-full min-w-0 items-start gap-2 rounded-lg p-2 text-left text-xs ${
                      current
                        ? "bg-emerald-400/10 text-emerald-100 ring-1 ring-emerald-400/40"
                        : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                    onClick={() => switchFile(entry.path, !!entry.recipe)}
                  >
                    <Icon size={15} className="mt-0.5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {entry.recipe?.identifier ?? entry.path.split("/").at(-1)}
                      </span>
                      <span className="block truncate text-[10px] text-zinc-500">
                        {entry.recipe ? RECIPE_KIND_LABELS[entry.recipe.kind] : "JSON 编辑"}
                      </span>
                    </span>
                  </button>
                );
              })}
              {entries.length === 0 && (
                <p className="p-2 text-[11px] text-zinc-500">还没有配方文件。</p>
              )}
            </div>
          </aside>
        )}

        <main
          aria-label="配方结构编辑"
          className={`min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-4 ${
            mobileTab === "inspector" ? "hidden lg:block" : ""
          }`}
          data-recipe-structure-pane
        >
          {preservedCount > 0 && (
            <div
              className="rounded-xl border border-sky-400/25 bg-sky-400/5 p-3 text-xs text-sky-100"
              data-preserved-fields
            >
              <p className="font-medium">以下字段不由可视化编辑器修改，保存时会原样保留：</p>
              <ul className="mt-1 space-y-0.5 text-sky-200/90">
                {preserved.topLevel.map((key) => (
                  <li key={`top:${key}`}>
                    顶层字段 <code>{key}</code>
                  </li>
                ))}
                {preserved.body.map((key) => (
                  <li key={`body:${key}`}>
                    配方字段 <code>{key}</code>
                  </li>
                ))}
                {preserved.description.map((key) => (
                  <li key={`desc:${key}`}>
                    description 字段 <code>{key}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {draft.kind === "shaped" && pattern && (
            <ShapedEditor
              recipe={draft}
              gridSize={gridSize}
              pattern={pattern}
              projectMap={projectMap}
              activeTarget={activeTarget}
              highlight={highlight}
              onSelectCell={selectCell}
              onClearCell={clearCell}
              onGridSizeChange={changeGridSize}
              onClearAll={clearGrid}
            />
          )}
          {draft.kind === "shapeless" && (
            <ShapelessEditor
              recipe={draft}
              projectMap={projectMap}
              activeTarget={activeTarget}
              highlight={highlight}
              onSelectIngredient={selectIngredient}
              onAddIngredient={addIngredient}
              onRemoveIngredient={removeIngredient}
              onMoveIngredient={moveIngredient}
              onSetIngredientCount={setIngredientCount}
            />
          )}
          {draft.kind === "furnace" && (
            <FurnaceEditor
              recipe={draft}
              projectMap={projectMap}
              activeTarget={activeTarget}
              highlight={highlight}
              onSelectInput={selectInput}
              onSelectOutput={selectOutput}
            />
          )}
          {draft.kind !== "furnace" && (
            <OutputPreviewCard
              recipe={draft}
              projectMap={projectMap}
              active={activeTarget.type === "output"}
              highlight={highlight}
              onSelect={() => {
                setActiveTarget({ type: "output" });
                setHighlight(null);
                if (isNarrowViewport()) setMobileTab("inspector");
              }}
            />
          )}

          <RecipeIssues issues={validation.issues} onLocate={locate} />

          {showJson && (
            <section
              aria-label="JSON 预览"
              data-recipe-json-panel
              className="min-w-0 space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-zinc-100">JSON 预览</h2>
                <span className="text-[11px] text-zinc-500">
                  保存时会与未识别字段合并后写入
                </span>
              </div>
              {draftDocument ? (
                <pre
                  className="max-h-80 overflow-auto rounded-lg bg-zinc-950 p-3 text-xs text-emerald-200"
                  data-recipe-json-preview
                >
                  {jsonText}
                </pre>
              ) : (
                <p className="text-xs text-amber-300">无法生成 JSON 预览，请检查配方字段。</p>
              )}
            </section>
          )}
        </main>

        <aside
          aria-label="材料与属性"
          data-recipe-inspector
          className={`min-h-0 w-full shrink-0 flex-col space-y-4 overflow-y-auto border-zinc-800 bg-zinc-950/30 p-3 sm:p-4 lg:flex lg:w-80 lg:border-l xl:w-96 ${
            mobileTab === "structure" ? "hidden lg:flex" : "flex"
          }`}
        >
          <section aria-label="材料选择器" className="min-w-0 space-y-2">
            <h2 className="text-sm font-medium text-zinc-100">材料选择器</h2>
            <MaterialPicker
              projectList={projectList}
              projectMap={projectMap}
              activeLabel={activeLabel}
              onPick={handlePick}
            />
          </section>

          <section
            aria-label="产物与属性"
            data-recipe-attributes
            className="min-w-0 space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
          >
            <h2 className="text-sm font-medium text-zinc-100">产物与属性</h2>
            <label className="grid gap-1.5 text-xs text-zinc-400">
              产物 ID
              <input
                aria-label="产物 ID"
                data-recipe-output-input
                autoCapitalize="off"
                spellCheck={false}
                className="control w-full font-mono text-xs"
                placeholder="minecraft:torch"
                value={draft.output}
                onChange={(event) => changeOutputText(event.target.value.trim())}
              />
            </label>
            {outputMaterial && (
              <div
                className={`flex min-w-0 items-center gap-2 rounded-lg border bg-zinc-950/60 p-2 ${
                  highlight === "output" ? "border-amber-300 ring-2 ring-amber-300" : "border-zinc-800"
                }`}
                data-output-status={outputMaterial.source}
              >
                <MaterialIcon status={outputMaterial} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs text-zinc-100">{outputMaterial.name}</span>
                    <MaterialBadge status={outputMaterial} />
                  </span>
                  <code className="block truncate text-[11px] text-zinc-400">
                    {outputMaterial.id}
                  </code>
                </span>
              </div>
            )}
            {outputMaterial && (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                {outputMaterial.description}
              </p>
            )}
            {draft.kind !== "furnace" && (
              <label className="grid gap-1.5 text-xs text-zinc-400">
                产物数量（1–64）
                <input
                  ref={countRef}
                  type="number"
                  min={1}
                  max={64}
                  step={1}
                  aria-label="产物数量"
                  data-output-count-input
                  className={`control w-full ${highlight === "count" ? "ring-2 ring-amber-300" : ""}`}
                  value={draft.count || ""}
                  onChange={(event) =>
                    setCount(event.target.value === "" ? 0 : Number(event.target.value))
                  }
                />
              </label>
            )}
            {draft.kind === "furnace" && (
              <div
                data-station-editor
                className={`space-y-2 rounded-xl border bg-zinc-950/60 p-3 ${
                  highlight === "stations"
                    ? "border-amber-300 ring-2 ring-amber-300"
                    : "border-zinc-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-zinc-200">熔炼设备标签</h3>
                  <span className="text-[10px] text-zinc-500">tags</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {stationOptions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={draft.stations.includes(tag)}
                      data-station-tag={tag}
                      className="action min-h-8 px-2 text-xs"
                      onClick={() => toggleStation(tag)}
                    >
                      {stationLabel(tag)}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  Bedrock 熔炼配方通过 tags 指定可用设备，没有自定义熔炼时间字段；请至少保留一种设备。
                </p>
              </div>
            )}
            {draft.kind === "shaped" && (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                已放置 {draft.slots.filter(Boolean).length} 个材料格；网格尺寸可在结构编辑区调整（1×1、2×2、3×3）。
              </p>
            )}
            {draft.kind === "shapeless" && (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                材料顺序只影响列表显示；每个材料的数量可在结构编辑区单独调整。
              </p>
            )}
          </section>
        </aside>
      </div>

      {pendingKind && (
        <Panel title="切换配方类型" layout="confirm" onClose={() => setPendingKind(null)}>
          <div className="space-y-4 p-5" data-kind-change-confirm>
            <p className="text-sm leading-relaxed text-zinc-200">
              将配方从「{RECIPE_KIND_LABELS[pendingKind.from]}」切换为「
              {RECIPE_KIND_LABELS[pendingKind.to]}」。以下内容无法自动保留：
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-amber-200" data-dropped-list>
              {pendingKind.dropped.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            {pendingKind.changes.length > 0 && (
              <div>
                <p className="text-xs text-zinc-400">自动迁移：</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-zinc-300" data-changes-list>
                  {pendingKind.changes.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="action"
                data-kind-change-cancel
                onClick={() => setPendingKind(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="action danger"
                data-kind-change-confirm-button
                onClick={() => applyKindPlan(pendingKind)}
              >
                确认切换
              </button>
            </div>
          </div>
        </Panel>
      )}

      {pendingGrid && (
        <Panel title="缩小合成网格" layout="confirm" onClose={() => setPendingGrid(null)}>
          <div className="space-y-4 p-5" data-grid-shrink-confirm>
            <p className="text-sm leading-relaxed text-zinc-200">
              缩小为 {pendingGrid.size}×{pendingGrid.size} 后，以下格子中的材料将被移除：
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-amber-200" data-grid-cleared-list>
              {pendingGrid.cleared.map(({ index, item }) => (
                <li key={index}>
                  {slotLabel(index)}：{classifyMaterial(item, projectMap).name}（{item}）
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="action"
                data-grid-shrink-cancel
                onClick={() => setPendingGrid(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="action danger"
                data-grid-shrink-confirm-button
                onClick={() => applyGridSize(pendingGrid.size, pendingGrid.nextSlots)}
              >
                确认缩小
              </button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );

  if (mode === "panel") {
    return (
      <Panel title={path ? "编辑配方" : "新建配方"} layout="editor" onClose={handleClose}>
        {editor}
      </Panel>
    );
  }
  return editor;
}
