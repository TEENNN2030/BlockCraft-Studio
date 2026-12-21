import { TARGET_FORMAT_VERSION } from "./constants.js";
import type { VirtualFileSystem } from "./vfs.js";

export const recipeKinds = {
  shaped: "minecraft:recipe_shaped",
  shapeless: "minecraft:recipe_shapeless",
  furnace: "minecraft:recipe_furnace",
} as const;
export type RecipeKind = keyof typeof recipeKinds;

export interface ShapedRecipe {
  kind: "shaped";
  identifier: string;
  /** 9 cells in row-major order (index = y * 3 + x). Empty string means empty cell. */
  slots: string[];
  output: string;
  count: number;
  stations: string[];
}

export interface ShapelessIngredient {
  item: string;
  /** Only present when the original document or the user set an explicit quantity. */
  count?: number;
}

export interface ShapelessRecipe {
  kind: "shapeless";
  identifier: string;
  /** Ingredient entries in document order. Order is preserved as-is. */
  ingredients: ShapelessIngredient[];
  output: string;
  count: number;
  stations: string[];
}

export interface FurnaceRecipe {
  kind: "furnace";
  identifier: string;
  input: string;
  output: string;
  /** Smelting stations (`tags` in the recipe document). */
  stations: string[];
}

export type Recipe = ShapedRecipe | ShapelessRecipe | FurnaceRecipe;

export function isRecipeFilePath(path: string | null): path is string {
  return !!path && /^BP\/recipes\/.+\.json$/i.test(path);
}

export function emptyRecipe(namespace: string, output = ""): ShapedRecipe {
  return {
    kind: "shaped",
    identifier: `${namespace}:${output.split(":")[1] ?? ""}`,
    slots: Array(9).fill(""),
    output,
    count: 1,
    stations: ["crafting_table"],
  };
}

type JsonObject = Record<string, unknown>;
function object(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function simpleItem(value: unknown, allowCount = false) {
  if (
    !object(value) ||
    typeof value.item !== "string" ||
    Object.keys(value).some((k) => k !== "item" && !(allowCount && k === "count"))
  )
    throw new Error("包含标签、数据值或特殊材料，请用 JSON 编辑。");
  const count = value.count ?? 1;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 64)
    throw new Error("物品数量无效。");
  return { item: value.item, count };
}

export function readRecipe(raw: string): Recipe {
  const file = JSON.parse(raw) as JsonObject;
  const kind = (Object.keys(recipeKinds) as RecipeKind[]).find((k) => file[recipeKinds[k]]);
  if (!kind || Object.keys(file).filter((k) => k.startsWith("minecraft:recipe_")).length !== 1)
    throw new Error("该配方类型请用 JSON 编辑。");
  const body = file[recipeKinds[kind]];
  if (
    !object(body) ||
    !object(body.description) ||
    typeof body.description.identifier !== "string" ||
    !Array.isArray(body.tags) ||
    !body.tags.every((t) => typeof t === "string")
  )
    throw new Error("请在 JSON 中检查配方描述和工作站。");
  if (kind === "furnace") {
    if (typeof body.input !== "string" || typeof body.output !== "string")
      throw new Error("复杂熔炼配方请用 JSON 编辑。");
    return {
      kind: "furnace",
      identifier: body.description.identifier,
      input: body.input,
      output: body.output,
      stations: [...body.tags],
    };
  }
  if (body.tags.length !== 1 || body.tags[0] !== "crafting_table")
    throw new Error("特殊工作站请用 JSON 编辑。");
  const result = simpleItem(body.result, true);
  if (kind === "shaped") {
    const { pattern, key } = body;
    if (!Array.isArray(pattern) || !object(key) || pattern.length > 3)
      throw new Error("无效的合成图案。");
    const keyItems = new Map<string, string>();
    for (const [symbol, entry] of Object.entries(key)) {
      if (symbol.length !== 1 || symbol === " ")
        throw new Error(`key 中的符号「${symbol}」无法与 pattern 单字符匹配，请用 JSON 编辑。`);
      keyItems.set(symbol, simpleItem(entry).item);
    }
    const slots = Array(9).fill("");
    const usedSymbols = new Set<string>();
    pattern.forEach((row, y) => {
      if (typeof row !== "string" || row.length > 3) throw new Error("合成图案超出九宫格。");
      for (let x = 0; x < row.length; x++) {
        const symbol = row.charAt(x);
        if (symbol === " ") continue;
        const item = keyItems.get(symbol);
        if (item === undefined)
          throw new Error(`pattern 中的符号「${symbol}」没有在 key 中定义，请用 JSON 编辑。`);
        usedSymbols.add(symbol);
        slots[y * 3 + x] = item;
      }
    });
    for (const symbol of keyItems.keys()) {
      if (!usedSymbols.has(symbol))
        throw new Error(`key 中的符号「${symbol}」没有在 pattern 中使用，请用 JSON 编辑。`);
    }
    return {
      kind: "shaped",
      identifier: body.description.identifier,
      slots,
      output: result.item,
      count: result.count,
      stations: ["crafting_table"],
    };
  }
  if (!Array.isArray(body.ingredients)) throw new Error("无效的材料列表。");
  const ingredients: ShapelessIngredient[] = [];
  let total = 0;
  for (const ingredient of body.ingredients) {
    const { item, count } = simpleItem(ingredient, true);
    total += count;
    if (total > 9) throw new Error("材料超过九格，请用 JSON 编辑。");
    ingredients.push(
      object(ingredient) && "count" in ingredient ? { item, count } : { item },
    );
  }
  return {
    kind: "shapeless",
    identifier: body.description.identifier,
    ingredients,
    output: result.item,
    count: result.count,
    stations: ["crafting_table"],
  };
}

const SYMBOL_POOL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export interface ShapedPatternResult {
  pattern: string[];
  key: Record<string, { item: string }>;
}

/**
 * Builds a compacted pattern/key pair from a 3x3 slot grid. When an existing
 * `key` is supplied, symbols already used for an item are kept so saving an
 * unchanged recipe does not needlessly rename its mapping symbols.
 */
export function shapedPattern(
  slots: string[],
  originalKey?: Record<string, unknown>,
): ShapedPatternResult {
  const preferred = new Map<string, string>();
  if (originalKey) {
    for (const [symbol, entry] of Object.entries(originalKey)) {
      if (symbol.length !== 1 || symbol === " ") continue;
      if (!object(entry) || typeof entry.item !== "string") continue;
      if (Object.keys(entry).some((k) => k !== "item")) continue;
      if (!preferred.has(entry.item)) preferred.set(entry.item, symbol);
    }
  }
  const usedSymbols = new Set<string>();
  const itemSymbols = new Map<string, string>();
  const grid = Array.from({ length: 9 }, (_, index) => slots[index] ?? "");
  let left = 2;
  let right = 0;
  let top = 2;
  let bottom = 0;
  const symbols = grid.map((item, index) => {
    if (!item) return " ";
    left = Math.min(left, index % 3);
    right = Math.max(right, index % 3);
    top = Math.min(top, Math.floor(index / 3));
    bottom = Math.max(bottom, Math.floor(index / 3));
    let symbol = itemSymbols.get(item);
    if (!symbol) {
      const wanted = preferred.get(item);
      if (wanted && !usedSymbols.has(wanted)) symbol = wanted;
      if (!symbol) {
        symbol = [...SYMBOL_POOL].find((candidate) => !usedSymbols.has(candidate)) ?? "A";
      }
      usedSymbols.add(symbol);
      itemSymbols.set(item, symbol);
    }
    return symbol;
  });
  const pattern: string[] = [];
  for (let y = top; y <= bottom; y++) {
    pattern.push(symbols.slice(3 * y + left, 3 * y + right + 1).join(""));
  }
  const key: Record<string, { item: string }> = {};
  for (const [item, symbol] of itemSymbols) key[symbol] = { item };
  return { pattern, key };
}

function resultDocument(
  recipe: { output: string; count: number },
  existingBody?: JsonObject,
): JsonObject {
  const originalResult =
    existingBody && object(existingBody.result) ? existingBody.result : undefined;
  if (originalResult && !("count" in originalResult) && recipe.count === 1) {
    return { item: recipe.output };
  }
  return { item: recipe.output, count: recipe.count };
}

export function recipeDocument(
  recipe: Recipe,
  original?: string,
  options?: { allowTypeChange?: boolean },
): JsonObject {
  const { kind, identifier } = recipe;
  const type = recipeKinds[kind];
  const file: JsonObject = original
    ? (JSON.parse(original) as JsonObject)
    : { format_version: TARGET_FORMAT_VERSION };
  if (!object(file)) throw new Error("配方文件顶层必须是对象。");
  const existingBody = object(file[type]) ? (file[type] as JsonObject) : undefined;
  const oldKeys = Object.keys(file).filter(
    (key) => key.startsWith("minecraft:recipe_") && key !== type,
  );
  let oldDescription: JsonObject = {};
  if (oldKeys.length) {
    if (!options?.allowTypeChange) throw new Error("配方类型已变更，请重新打开配方。");
    for (const key of oldKeys) {
      const oldBody = file[key];
      if (object(oldBody) && object(oldBody.description)) oldDescription = oldBody.description;
      delete file[key];
    }
  }
  const body: JsonObject = existingBody ? { ...existingBody } : {};
  const baseDescription = existingBody
    ? object(existingBody.description)
      ? existingBody.description
      : {}
    : oldDescription;
  body.description = { ...baseDescription, identifier };
  if (recipe.kind === "furnace") {
    body.tags = [...recipe.stations];
    body.input = recipe.input;
    body.output = recipe.output;
  } else {
    body.tags = ["crafting_table"];
    if (recipe.kind === "shaped") {
      const originalKey =
        existingBody && object(existingBody.key) ? existingBody.key : undefined;
      const { pattern, key } = shapedPattern(recipe.slots, originalKey);
      body.pattern = pattern;
      body.key = key;
    } else {
      body.ingredients = recipe.ingredients.map(({ item, count }) =>
        count !== undefined ? { item, count } : { item },
      );
    }
    body.result = resultDocument(recipe, existingBody);
  }
  file[type] = body;
  return file;
}

export const recipeItemId = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
export const recipeIdentifierId = /^[a-z0-9_.-]+:[a-z0-9_.-]+$/;

export interface WriteRecipeOptions {
  /** Required when an existing recipe file changes from one recipe type to another. */
  allowTypeChange?: boolean;
}

export function writeRecipe(
  vfs: VirtualFileSystem,
  recipe: Recipe,
  path?: string,
  options?: WriteRecipeOptions,
): string {
  const { identifier, output } = recipe;
  if (!recipeIdentifierId.test(identifier))
    throw new Error("请填写配方 ID，例如 myteam:ruby_sword（命名空间:名称，仅小写字母、数字、下划线、点或短横线）。");
  if (!recipeItemId.test(output)) throw new Error("请选择产物或填写有效的物品 ID。");
  if (recipe.kind === "furnace") {
    if (!recipeItemId.test(recipe.input)) throw new Error("请选择有效的熔炼原料。");
    if (!recipe.stations.length || recipe.stations.some((tag) => !tag.trim()))
      throw new Error("请至少选择一种熔炼设备。");
  } else {
    if (!Number.isInteger(recipe.count) || recipe.count < 1 || recipe.count > 64)
      throw new Error("产物数量应为 1–64 的整数。");
    if (recipe.kind === "shaped") {
      const items = recipe.slots.filter(Boolean);
      if (!items.length) throw new Error("请放入至少一个合成材料。");
      const invalid = items.find((id) => !recipeItemId.test(id));
      if (invalid) throw new Error(`材料 ID「${invalid}」格式无效，请使用 命名空间:物品ID。`);
    } else {
      if (!recipe.ingredients.length) throw new Error("请添加至少一个合成材料。");
      let total = 0;
      for (const ingredient of recipe.ingredients) {
        if (!recipeItemId.test(ingredient.item))
          throw new Error(`材料 ID「${ingredient.item}」格式无效，请使用 命名空间:物品ID。`);
        const count = ingredient.count ?? 1;
        if (!Number.isInteger(count) || count < 1 || count > 64)
          throw new Error("材料数量应为 1–64 的整数。");
        total += count;
      }
      if (total > 9) throw new Error("无序合成材料总数不能超过 9 个。");
    }
  }
  const target = path ?? `BP/recipes/${identifier.split(":")[1]}.json`;
  if (!path && vfs.has(target)) throw new Error("同名文件已存在，请换一个配方 ID。");
  if (path) {
    if (!isRecipeFilePath(path)) throw new Error("请重新打开原配方。");
    const original = vfs.readText(path);
    if (original === undefined) throw new Error("请重新打开原配方。");
    const originalRecipe = readRecipe(original);
    if (originalRecipe.kind !== recipe.kind && !options?.allowTypeChange)
      throw new Error("请重新打开原配方。");
  }
  for (const other of vfs.listFiles("BP/recipes/")) {
    if (other === target || !isRecipeFilePath(other)) continue;
    let file: Record<string, { description?: { identifier?: string } }>;
    try {
      file = vfs.readJson(other) ?? {};
    } catch {
      continue;
    }
    if (
      Object.entries(file).some(
        ([key, value]) =>
          key.startsWith("minecraft:recipe_") && value?.description?.identifier === identifier,
      )
    )
      throw new Error(`该配方 ID 已在 ${other} 中使用。`);
  }
  vfs.writeJson(
    target,
    recipeDocument(recipe, path ? vfs.readText(path) : undefined, {
      allowTypeChange: options?.allowTypeChange,
    }),
  );
  return target;
}

export interface RecipeKindChangePlan {
  from: RecipeKind;
  to: RecipeKind;
  next: Recipe;
  /** Human-readable conversions that preserve meaning. */
  changes: string[];
  /** Data or semantics that would be discarded or changed by the conversion. */
  dropped: string[];
  /** True when the user must confirm before the conversion is applied. */
  requiresConfirmation: boolean;
}

const KNOWN_BODY_KEYS: Record<RecipeKind, readonly string[]> = {
  shaped: ["description", "tags", "pattern", "key", "result"],
  shapeless: ["description", "tags", "ingredients", "result"],
  furnace: ["description", "tags", "input", "output"],
};

function extraBodyFields(raw: string | undefined, kind: RecipeKind): string[] {
  if (!raw) return [];
  try {
    const file = JSON.parse(raw) as unknown;
    if (!object(file)) return [];
    const body = file[recipeKinds[kind]];
    if (!object(body)) return [];
    const known = new Set(KNOWN_BODY_KEYS[kind]);
    return Object.keys(body).filter((key) => !known.has(key));
  } catch {
    return [];
  }
}

/**
 * Plans a recipe type change. Conversions that would discard layout, extra
 * materials, output counts, stations or unknown fields are flagged with
 * `requiresConfirmation` and list every loss in `dropped`.
 */
export function planRecipeKindChange(
  recipe: Recipe,
  nextKind: RecipeKind,
  originalRaw?: string,
): RecipeKindChangePlan {
  if (recipe.kind === nextKind) {
    return {
      from: recipe.kind,
      to: nextKind,
      next: recipe,
      changes: [],
      dropped: [],
      requiresConfirmation: false,
    };
  }
  const changes: string[] = [];
  const dropped: string[] = [];
  const extras = extraBodyFields(originalRaw, recipe.kind);
  if (extras.length) dropped.push(`旧配方中的扩展字段：${extras.join("、")}`);

  let next: Recipe;
  if (recipe.kind === "shaped" && nextKind === "shapeless") {
    const items = recipe.slots.filter(Boolean);
    const ingredients: ShapelessIngredient[] = items.map((item) => ({ item }));
    changes.push(`将有序网格转换为无序材料列表（共 ${ingredients.length} 个材料）`);
    if (items.length > 1) dropped.push("有序合成的摆放位置（pattern 与 key）");
    next = {
      kind: "shapeless",
      identifier: recipe.identifier,
      ingredients,
      output: recipe.output,
      count: recipe.count,
      stations: ["crafting_table"],
    };
  } else if (recipe.kind === "shapeless" && nextKind === "shaped") {
    const slots = Array(9).fill("");
    let index = 0;
    let total = 0;
    for (const ingredient of recipe.ingredients) {
      const count = ingredient.count ?? 1;
      total += count;
      for (let n = 0; n < count && index < 9; n++) slots[index++] = ingredient.item;
    }
    changes.push(
      total > 0
        ? `将无序材料列表按顺序放入 3×3 网格（共 ${total} 格）`
        : "将空材料列表转换为空网格",
    );
    if (total > 1) dropped.push("无序合成不限制摆放位置的特性（有序合成要求按网格摆放）");
    next = {
      kind: "shaped",
      identifier: recipe.identifier,
      slots,
      output: recipe.output,
      count: recipe.count,
      stations: ["crafting_table"],
    };
  } else if (recipe.kind === "furnace") {
    if (nextKind === "shaped") {
      const slots = Array(9).fill("");
      if (recipe.input) slots[0] = recipe.input;
      changes.push(
        recipe.input ? `熔炼原料「${recipe.input}」放入网格第 1 格` : "合成网格保持为空",
      );
      changes.push("工作站改为工作台（crafting_table）");
      changes.push("产物数量设为 1");
      if (recipe.stations.length) dropped.push(`熔炼设备标签：${recipe.stations.join("、")}`);
      next = {
        kind: "shaped",
        identifier: recipe.identifier,
        slots,
        output: recipe.output,
        count: 1,
        stations: ["crafting_table"],
      };
    } else {
      const ingredients: ShapelessIngredient[] = recipe.input
        ? [{ item: recipe.input }]
        : [];
      changes.push(
        recipe.input ? `熔炼原料「${recipe.input}」作为无序材料` : "材料列表保持为空",
      );
      changes.push("工作站改为工作台（crafting_table）");
      changes.push("产物数量设为 1");
      if (recipe.stations.length) dropped.push(`熔炼设备标签：${recipe.stations.join("、")}`);
      next = {
        kind: "shapeless",
        identifier: recipe.identifier,
        ingredients,
        output: recipe.output,
        count: 1,
        stations: ["crafting_table"],
      };
    }
  } else {
    // shaped or shapeless -> furnace
    let input = "";
    const extra: string[] = [];
    if (recipe.kind === "shaped") {
      const items = recipe.slots.filter(Boolean);
      input = items[0] ?? "";
      extra.push(...items.slice(1));
    } else {
      const first = recipe.ingredients[0];
      input = first?.item ?? "";
      if (first && (first.count ?? 1) > 1) {
        extra.push(`${first.item} × ${(first.count ?? 1) - 1}`);
      }
      for (const ingredient of recipe.ingredients.slice(1)) {
        const count = ingredient.count ?? 1;
        extra.push(count > 1 ? `${ingredient.item} × ${count}` : ingredient.item);
      }
    }
    if (extra.length) dropped.push(`额外材料：${extra.join("、")}`);
    if (recipe.count !== 1) dropped.push(`产物数量 ${recipe.count}（熔炼配方固定产出 1 个）`);
    changes.push(input ? `熔炼原料设为「${input}」` : "熔炼原料保持为空");
    changes.push("工作站改为熔炉（furnace）");
    next = {
      kind: "furnace",
      identifier: recipe.identifier,
      input,
      output: recipe.output,
      stations: ["furnace"],
    };
  }
  return {
    from: recipe.kind,
    to: nextKind,
    next,
    changes,
    dropped,
    requiresConfirmation: dropped.length > 0,
  };
}
