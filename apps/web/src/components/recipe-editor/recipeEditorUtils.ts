import {
  PLACEHOLDER_PNG_BASE64,
  RECIPE_MATERIAL_CATALOG,
  RECIPE_MATERIAL_CATEGORY_LABELS,
  type Recipe,
  type RecipeKind,
  type RecipeMaterial,
  type RecipeMaterialCategory,
  type ShapedRecipe,
  type ShapelessIngredient,
  type ValidationIssue,
  type VfsSnapshot,
  VirtualFileSystem,
  getRecipeMaterial,
  listRegisteredItems,
  recipeDocument,
  recipeIdentifierId,
  recipeItemId,
  shapedPattern,
  validateProject,
} from "@mc-studio/bedrock";

export const RECIPE_KIND_LABELS: Record<RecipeKind, string> = {
  shaped: "有序合成",
  shapeless: "无序合成",
  furnace: "熔炼",
};

export const FURNACE_STATIONS = [
  { id: "furnace", label: "熔炉" },
  { id: "blast_furnace", label: "高炉" },
  { id: "smoker", label: "烟熏炉" },
  { id: "campfire", label: "营火" },
  { id: "soul_campfire", label: "灵魂营火" },
] as const;

export function stationLabel(tag: string): string {
  return FURNACE_STATIONS.find((station) => station.id === tag)?.label ?? tag;
}

export function recipeTypeKey(kind: RecipeKind): string {
  return `minecraft:recipe_${kind}`;
}

export interface ProjectMaterial {
  id: string;
  name: string;
  iconBase64?: string;
  path: string;
  menuCategory: string;
}

export type MaterialSource = "project" | "vanilla" | "custom" | "unknown" | "invalid";
export type MaterialTone = "emerald" | "sky" | "amber" | "red";

export interface MaterialStatus {
  /** Raw trimmed id (may be empty or invalid). */
  id: string;
  source: MaterialSource;
  /** True only when the id matches the recipe item identifier grammar. */
  valid: boolean;
  name: string;
  namespace: string;
  shortId: string;
  category?: RecipeMaterialCategory;
  categoryLabel?: string;
  badge: string;
  description: string;
  tone: MaterialTone;
  projectPath?: string;
  iconBase64?: string;
}

export function collectProjectMaterials(snapshot: VfsSnapshot): ProjectMaterial[] {
  const vfs = VirtualFileSystem.fromSnapshot(snapshot);
  const seen = new Set<string>();
  const list: ProjectMaterial[] = [];
  for (const item of listRegisteredItems(vfs)) {
    if (item.parseError || seen.has(item.identifier)) continue;
    seen.add(item.identifier);
    list.push({
      id: item.identifier,
      name: item.displayNameZh || item.displayNameEn || item.identifier,
      iconBase64: item.iconBase64,
      path: item.path,
      menuCategory: item.menuCategory,
    });
  }
  return list;
}

export function indexProjectMaterials(
  list: ProjectMaterial[],
): Map<string, ProjectMaterial> {
  return new Map(list.map((item) => [item.id, item]));
}

export function hasRealProjectTexture(material: { iconBase64?: string }): boolean {
  return !!material.iconBase64 && material.iconBase64 !== PLACEHOLDER_PNG_BASE64;
}

export function classifyMaterial(
  rawId: string,
  project: ReadonlyMap<string, ProjectMaterial>,
): MaterialStatus {
  const id = rawId.trim();
  const colon = id.indexOf(":");
  const namespace = colon >= 0 ? id.slice(0, colon) : "";
  const shortId = colon >= 0 ? id.slice(colon + 1) : id;
  if (!recipeItemId.test(id)) {
    return {
      id,
      source: "invalid",
      valid: false,
      name: id || "未填写",
      namespace,
      shortId,
      badge: "无法识别的 ID",
      description: id
        ? "ID 不符合「命名空间:名称」格式，应为小写字母、数字、下划线、点或短横线，例如 minecraft:diamond 或 myteam:ruby_sword。"
        : "尚未选择物品。",
      tone: "red",
    };
  }
  const projectItem = project.get(id);
  if (projectItem) {
    return {
      id,
      source: "project",
      valid: true,
      name: projectItem.name,
      namespace,
      shortId,
      badge: "项目物品",
      description: `当前项目中已定义的物品（${projectItem.path}）。`,
      tone: "emerald",
      projectPath: projectItem.path,
      iconBase64: projectItem.iconBase64,
    };
  }
  const vanilla = getRecipeMaterial(id);
  if (vanilla) {
    return {
      id,
      source: "vanilla",
      valid: true,
      name: vanilla.name,
      namespace,
      shortId,
      category: vanilla.category,
      categoryLabel: RECIPE_MATERIAL_CATEGORY_LABELS[vanilla.category],
      badge: "已知原版",
      description: `已知原版物品 · ${RECIPE_MATERIAL_CATEGORY_LABELS[vanilla.category]}。`,
      tone: "sky",
    };
  }
  if (id.startsWith("minecraft:")) {
    return {
      id,
      source: "unknown",
      valid: true,
      name: shortId,
      namespace,
      shortId,
      badge: "未收录的原版 ID",
      description:
        "以 minecraft: 开头，但不在本地材料目录中，无法确认该物品是否存在于当前版本；请核对 Bedrock 物品 ID。",
      tone: "amber",
    };
  }
  return {
    id,
    source: "custom",
    valid: true,
    name: shortId,
    namespace,
    shortId,
    badge: "自定义 ID",
    description:
      "格式有效，但不在当前项目中，也不是已知原版物品；可能来自其他行为包或尚未创建，校验会给出警告。",
    tone: "amber",
  };
}

export type MaterialFilter = "all" | "project" | RecipeMaterialCategory;

export interface MaterialFilterResult {
  project: ProjectMaterial[];
  vanilla: RecipeMaterial[];
}

export function filterMaterials(
  projectList: ProjectMaterial[],
  query: string,
  filter: MaterialFilter,
): MaterialFilterResult {
  const q = query.trim().toLowerCase();
  const matches = (id: string, name: string) =>
    !q || id.toLowerCase().includes(q) || name.toLowerCase().includes(q);
  const project =
    filter === "all" || filter === "project"
      ? projectList.filter((item) => matches(item.id, item.name))
      : [];
  const vanilla =
    filter === "project"
      ? []
      : RECIPE_MATERIAL_CATALOG.filter(
          (item) => (filter === "all" || item.category === filter) && matches(item.id, item.name),
        );
  return { project, vanilla };
}

export type GridSize = 1 | 2 | 3;

export function deriveGridSize(slots: string[], fallback: GridSize = 3): GridSize {
  let maxIndex = -1;
  slots.forEach((item, index) => {
    if (item) maxIndex = Math.max(maxIndex, index);
  });
  if (maxIndex < 0) return fallback;
  const row = Math.floor(maxIndex / 3);
  const col = maxIndex % 3;
  return (Math.max(row, col) + 1) as GridSize;
}

export function gridIndices(size: GridSize): number[] {
  const indices: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) indices.push(y * 3 + x);
  }
  return indices;
}

export function slotPosition(index: number): { row: number; col: number } {
  return { row: Math.floor(index / 3) + 1, col: (index % 3) + 1 };
}

export function slotLabel(index: number): string {
  const { row, col } = slotPosition(index);
  return `第 ${row} 行第 ${col} 列`;
}

export function gridSizeChange(
  slots: string[],
  next: GridSize,
): { nextSlots: string[]; cleared: Array<{ index: number; item: string }> } {
  const allowed = new Set(gridIndices(next));
  const nextSlots = Array.from({ length: 9 }, (_, index) => slots[index] ?? "");
  const cleared: Array<{ index: number; item: string }> = [];
  nextSlots.forEach((item, index) => {
    if (item && !allowed.has(index)) {
      cleared.push({ index, item });
      nextSlots[index] = "";
    }
  });
  return { nextSlots, cleared };
}

export interface ShapelessStats {
  entries: number;
  totalInput: number;
  distinct: number;
  outputCount: number;
}

export function shapelessStats(
  ingredients: ShapelessIngredient[],
  outputCount: number,
): ShapelessStats {
  const distinct = new Set(ingredients.map((ingredient) => ingredient.item).filter(Boolean));
  const totalInput = ingredients.reduce(
    (sum, ingredient) => (ingredient.item ? sum + (ingredient.count ?? 1) : sum),
    0,
  );
  return {
    entries: ingredients.length,
    totalInput,
    distinct: distinct.size,
    outputCount,
  };
}

/** Number of input items consumed by a recipe (output is not counted). */
export function countInputUsage(recipe: Recipe, itemId: string): number {
  if (!itemId) return 0;
  if (recipe.kind === "shaped") return recipe.slots.filter((id) => id === itemId).length;
  if (recipe.kind === "shapeless") {
    return recipe.ingredients.reduce(
      (sum, ingredient) =>
        ingredient.item === itemId ? sum + (ingredient.count ?? 1) : sum,
      0,
    );
  }
  return recipe.input === itemId ? 1 : 0;
}

export type RecipeFocusTarget =
  | { type: "cell"; index: number }
  | { type: "ingredient"; index: number }
  | { type: "input" }
  | { type: "output" }
  | { type: "count" }
  | { type: "identifier" }
  | { type: "stations" }
  | { type: "grid" }
  | { type: "ingredients" };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function docBody(doc: unknown, kind: RecipeKind): Record<string, unknown> | undefined {
  const file = asRecord(doc);
  return asRecord(file?.[recipeTypeKey(kind)]);
}

function shapedKeyItem(doc: unknown, kind: RecipeKind, symbol: string): string | undefined {
  const key = asRecord(docBody(doc, kind)?.key);
  const entry = key?.[symbol];
  const first = Array.isArray(entry) ? entry[0] : entry;
  const item = asRecord(first)?.item;
  return typeof item === "string" ? item : undefined;
}

function patternUsesSymbol(doc: unknown, kind: RecipeKind, symbol: string): boolean {
  const pattern = docBody(doc, kind)?.pattern;
  if (!Array.isArray(pattern)) return false;
  return pattern.some((row) => typeof row === "string" && row.includes(symbol));
}

/**
 * Maps a P0 validation issue pointer to the visual editor location that should
 * be highlighted. Returns null when the issue is not tied to a recipe field.
 */
export function issueFocusTarget(
  issue: ValidationIssue,
  recipe?: Recipe,
  rawDoc?: unknown,
): RecipeFocusTarget | null {
  if (!issue.pointer) return null;
  const segments = issue.pointer
    .split("/")
    .slice(1)
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (segments.length < 2) return null;
  const field = segments[1];
  const rest = segments.slice(2);
  if (field === "description" && rest[0] === "identifier") return { type: "identifier" };
  if (field === "tags") return { type: "stations" };
  if (field === "result") {
    if (rest[0] === "count") return { type: "count" };
    return { type: "output" };
  }
  if (field === "input") return { type: "input" };
  if (field === "output") return { type: "output" };
  if (field === "pattern" || field === "key") {
    if (recipe?.kind === "shaped" && field === "key" && rest[0] && rawDoc) {
      const symbol = rest[0];
      if (patternUsesSymbol(rawDoc, "shaped", symbol)) {
        const item = shapedKeyItem(rawDoc, "shaped", symbol);
        const index = item ? recipe.slots.findIndex((id) => id === item) : -1;
        if (index >= 0) return { type: "cell", index };
      }
    }
    return { type: "grid" };
  }
  if (field === "ingredients") {
    const index = rest[0] === undefined ? Number.NaN : Number(rest[0]);
    if (Number.isInteger(index) && index >= 0) return { type: "ingredient", index };
    return { type: "ingredients" };
  }
  return null;
}

export interface DraftValidation {
  issues: ValidationIssue[];
  counts: { error: number; warning: number; info: number };
}

function summarizeIssues(issues: ValidationIssue[]): DraftValidation["counts"] {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const issue of issues) counts[issue.severity] += 1;
  return counts;
}

/**
 * Runs the P0 project validator against a temporary copy of the project where
 * the recipe file contains the current draft document. This keeps recipe
 * feedback on the exact same rules used for validation and export.
 */
export function validateRecipeDraft(
  snapshot: VfsSnapshot,
  path: string | null,
  draft: Recipe,
): DraftValidation {
  const vfs = VirtualFileSystem.fromSnapshot(snapshot);
  let targetPath = path;
  let original: string | undefined;
  if (path) {
    original = vfs.readText(path);
  } else {
    targetPath = "BP/recipes/__draft__.json";
    let n = 1;
    while (vfs.has(targetPath)) targetPath = `BP/recipes/__draft_${n++}__.json`;
  }
  if (!targetPath) targetPath = "BP/recipes/__draft__.json";
  let doc: Record<string, unknown>;
  try {
    doc = recipeDocument(draft, path ? original : undefined, { allowTypeChange: true });
  } catch (error) {
    const issue: ValidationIssue = {
      severity: "error",
      code: "RECIPE_DOCUMENT",
      title: "无法生成配方文档",
      message: error instanceof Error ? error.message : String(error),
      suggestion: "请检查配方字段，或切换到 JSON 视图手动调整。",
      path: targetPath,
    };
    return { issues: [issue], counts: summarizeIssues([issue]) };
  }
  vfs.writeText(targetPath, `${JSON.stringify(doc, null, 2)}\n`);
  const result = validateProject(vfs);
  const issues: ValidationIssue[] = [];
  for (const issue of result.issues) {
    if (issue.path === targetPath) {
      issues.push(issue);
    } else if (
      issue.code === "RECIPE_DUPLICATE_IDENTIFIER" &&
      issue.resource === draft.identifier
    ) {
      issues.push({
        ...issue,
        path: targetPath,
        pointer: `/${recipeTypeKey(draft.kind)}/description/identifier`,
        message: `配方 ID「${draft.identifier}」已在 ${issue.path} 中使用。`,
      });
    }
  }
  if (!path && recipeIdentifierId.test(draft.identifier)) {
    const short = draft.identifier.split(":")[1];
    const target = short ? `BP/recipes/${short}.json` : "";
    if (target && target !== targetPath && vfs.has(target)) {
      issues.push({
        severity: "error",
        code: "RECIPE_FILE_EXISTS",
        title: "配方文件名冲突",
        message: `已存在配方文件 ${target}，请换一个配方 ID。`,
        suggestion: "修改配方 ID，使短名称与现有配方文件不重复。",
        path: targetPath,
        pointer: `/${recipeTypeKey(draft.kind)}/description/identifier`,
      });
    }
  }
  const seen = new Set<string>();
  const unique = issues.filter((issue) => {
    const key = `${issue.code}\n${issue.path}\n${issue.pointer ?? ""}\n${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { issues: unique, counts: summarizeIssues(unique) };
}

const KNOWN_TOP_LEVEL = new Set([
  "format_version",
  "minecraft:recipe_shaped",
  "minecraft:recipe_shapeless",
  "minecraft:recipe_furnace",
]);
const KNOWN_BODY_KEYS: Record<RecipeKind, ReadonlySet<string>> = {
  shaped: new Set(["description", "tags", "pattern", "key", "result"]),
  shapeless: new Set(["description", "tags", "ingredients", "result"]),
  furnace: new Set(["description", "tags", "input", "output"]),
};

export interface PreservedFields {
  topLevel: string[];
  body: string[];
  description: string[];
}

/** Lists fields the visual editor does not edit but keeps in the saved document. */
export function listPreservedFields(raw: string | undefined, kind: RecipeKind): PreservedFields {
  const empty: PreservedFields = { topLevel: [], body: [], description: [] };
  if (!raw) return empty;
  try {
    const file = asRecord(JSON.parse(raw));
    if (!file) return empty;
    const topLevel = Object.keys(file).filter((key) => !KNOWN_TOP_LEVEL.has(key));
    const body = asRecord(file[recipeTypeKey(kind)]);
    const bodyKeys = body
      ? Object.keys(body).filter((key) => !KNOWN_BODY_KEYS[kind].has(key))
      : [];
    const description = asRecord(body?.description);
    const descriptionKeys = description
      ? Object.keys(description).filter((key) => key !== "identifier")
      : [];
    return { topLevel, body: bodyKeys, description: descriptionKeys };
  } catch {
    return empty;
  }
}

export interface ShapedPreview {
  pattern: string[];
  key: Record<string, { item: string }>;
}

/** Pattern/key preview derived from the draft using the real document writer. */
export function shapedPreview(draft: ShapedRecipe, originalRaw?: string): ShapedPreview {
  try {
    const doc = recipeDocument(draft, originalRaw, { allowTypeChange: true });
    const body = asRecord(doc["minecraft:recipe_shaped"]);
    const pattern = Array.isArray(body?.pattern)
      ? body.pattern.filter((row): row is string => typeof row === "string")
      : [];
    const key: Record<string, { item: string }> = {};
    const rawKey = asRecord(body?.key);
    if (rawKey) {
      for (const [symbol, entry] of Object.entries(rawKey)) {
        const item = asRecord(entry)?.item;
        if (typeof item === "string") key[symbol] = { item };
      }
    }
    return { pattern, key };
  } catch {
    return shapedPattern(draft.slots);
  }
}

export function autoRecipeIdentifier(namespace: string, outputId: string): string {
  const colon = outputId.indexOf(":");
  const short = colon >= 0 ? outputId.slice(colon + 1) : outputId;
  return `${namespace}:${short}`;
}

export function formatOutputSummary(recipe: Recipe): string {
  return recipe.kind === "furnace" ? recipe.output : `${recipe.output} × ${recipe.count}`;
}

export function outputStatus(
  recipe: Recipe,
  project: ReadonlyMap<string, ProjectMaterial>,
): MaterialStatus {
  return classifyMaterial(recipe.output, project);
}

export function materialStatusFor(
  id: string,
  project: ReadonlyMap<string, ProjectMaterial>,
): MaterialStatus {
  return classifyMaterial(id, project);
}

export function materialDisplayName(
  id: string,
  project: ReadonlyMap<string, ProjectMaterial>,
): string {
  return classifyMaterial(id, project).name;
}
