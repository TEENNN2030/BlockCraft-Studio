import { recipeItemId as RECIPE_ITEM_ID, recipeKinds } from "../recipes.js";
import type { ValidationIssue } from "../types.js";
import type { VirtualFileSystem } from "../vfs.js";
import {
  type IssueInput,
  isPlainObject,
  issue,
  pointerJoin,
  previewValue,
  typeName,
} from "./helpers.js";

type JsonObject = Record<string, unknown>;
type IssueBase = Omit<IssueInput, "severity" | "code" | "title" | "message" | "suggestion">;

const RECIPE_IDENTIFIER = /^[a-z0-9_.-]+:[a-z0-9_.-]+$/;
const KNOWN_RECIPE_TYPES = Object.values(recipeKinds);

export interface RecipeValidationContext {
  parsedJson: Map<string, unknown>;
}

/** Structure only. The project graph owns cross-file resolution and dependency status. */
export function validateRecipes(
  vfs: VirtualFileSystem,
  ctx: RecipeValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const path of vfs.listFiles("BP/recipes/")) {
    if (!path.endsWith(".json")) continue;
    if (!ctx.parsedJson.has(path)) continue; // JSON syntax error is already reported
    validateRecipeFile(path, ctx.parsedJson.get(path), ctx, issues);
  }
  return issues;
}

function validateRecipeFile(
  path: string,
  file: unknown,
  ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  const base: IssueBase = { path };

  if (!isPlainObject(file)) {
    issues.push(
      issue({
        ...base,
        severity: "error",
        code: "RECIPE_SCHEMA",
        title: "配方文件格式错误",
        message: `配方文件必须是一个 JSON 对象，当前为${typeName(file)}。`,
        suggestion: "配方文件顶层应包含 format_version 与一个 minecraft:recipe_* 字段。",
      }),
    );
    return;
  }

  const recipeKeys = Object.keys(file).filter((key) => key.startsWith("minecraft:recipe_"));
  if (recipeKeys.length === 0) {
    issues.push(
      issue({
        ...base,
        severity: "error",
        code: "RECIPE_TYPE",
        title: "无法识别的配方类型",
        message: "文件中没有找到 minecraft:recipe_* 字段，无法识别配方类型。",
        suggestion:
          "使用 minecraft:recipe_shaped、minecraft:recipe_shapeless 或 minecraft:recipe_furnace。",
      }),
    );
    return;
  }
  if (recipeKeys.length > 1) {
    issues.push(
      issue({
        ...base,
        severity: "error",
        code: "RECIPE_TYPE",
        title: "一个文件包含多个配方",
        message: `文件中同时出现了 ${recipeKeys.join("、")}，一个配方文件只能包含一种配方。`,
        suggestion: "把多余的配方拆分到独立的 JSON 文件中。",
      }),
    );
    return;
  }

  const type = recipeKeys[0] as string;
  if (!(KNOWN_RECIPE_TYPES as readonly string[]).includes(type)) {
    issues.push(
      issue({
        ...base,
        severity: "info",
        code: "RECIPE_UNSUPPORTED",
        title: "未校验的配方类型",
        message: `暂不支持校验 ${type}，本次仅检查了 JSON 语法。`,
        suggestion: "当前仅对有序合成、无序合成、熔炼三种配方做结构校验。",
      }),
    );
    return;
  }

  const root = pointerJoin("", type);
  const body = file[type];
  if (!isPlainObject(body)) {
    issues.push(
      issue({
        ...base,
        pointer: root,
        severity: "error",
        code: "RECIPE_SCHEMA",
        title: "配方内容格式错误",
        message: `${type} 的值必须是对象，当前为${typeName(body)}。`,
        suggestion: "检查该配方类型的字段是否包裹在对象中。",
      }),
    );
    return;
  }

  // description.identifier
  const description = body.description;
  const identifierPointer = pointerJoin(root, "description", "identifier");
  if (
    !isPlainObject(description) ||
    typeof description.identifier !== "string" ||
    !description.identifier.trim()
  ) {
    issues.push(
      issue({
        ...base,
        pointer: identifierPointer,
        severity: "error",
        code: "RECIPE_IDENTIFIER",
        title: "缺少配方 ID",
        message: "配方缺少 description.identifier，或它不是非空字符串。",
        suggestion: "填写形如 myteam:ruby_sword 的配方 ID。",
      }),
    );
  } else if (!RECIPE_IDENTIFIER.test(description.identifier)) {
    issues.push(
      issue({
        ...base,
        pointer: identifierPointer,
        severity: "error",
        code: "RECIPE_IDENTIFIER",
        title: "配方 ID 格式错误",
        message: `配方 ID ${previewValue(description.identifier)} 不符合「命名空间:名称」格式。`,
        suggestion: "使用小写字母、数字、下划线、点或短横线，例如 myteam:ruby_sword。",
      }),
    );
  } else {
    base.resource = description.identifier;
  }

  // tags
  const tags = body.tags;
  if (
    !Array.isArray(tags) ||
    tags.length === 0 ||
    tags.some((tag) => typeof tag !== "string" || !tag.trim())
  ) {
    issues.push(
      issue({
        ...base,
        pointer: pointerJoin(root, "tags"),
        severity: "error",
        code: "RECIPE_TAGS",
        title: "配方工作站标签无效",
        message: "tags 必须是非空字符串数组。",
        suggestion: '工作台配方使用 ["crafting_table"]，熔炼配方使用 ["furnace"] 等设备标签。',
      }),
    );
  }

  // A valid extension is not necessarily editable. Do not turn unsupported
  // result arrays or tag selectors into a false hard error on re-export.
  if (Array.isArray(body.result) && body.result.length) {
    issues.push(
      issue({
        ...base,
        pointer: pointerJoin(root, "result"),
        severity: "info",
        code: "RECIPE_MULTIPLE_RESULTS",
        title: "多产物配方",
        message: "多产物仅检查可识别的物品引用，未完整校验产物结构。",
      }),
    );
    return;
  }
  if (type === "minecraft:recipe_shaped") validateShaped(body, root, base, ctx, issues);
  else if (type === "minecraft:recipe_shapeless") validateShapeless(body, root, base, ctx, issues);
  else validateFurnace(body, root, base, ctx, issues);
}

function checkItemReference(
  itemId: string,
  pointer: string,
  base: IssueBase,
  _ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  if (!RECIPE_ITEM_ID.test(itemId)) {
    issues.push(
      issue({
        ...base,
        pointer,
        severity: "error",
        code: "RECIPE_ITEM_ID",
        title: "物品 ID 格式错误",
        message: `物品 ID ${previewValue(itemId)} 不符合「命名空间:名称」格式。`,
        suggestion:
          "使用小写字母、数字、下划线、点或短横线，例如 myteam:ruby_sword 或 minecraft:diamond。",
      }),
    );
    return;
  }
}

function validateResult(
  body: JsonObject,
  root: string,
  base: IssueBase,
  ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  const result = body.result;
  const pointer = pointerJoin(root, "result");
  if (!isPlainObject(result)) {
    issues.push(
      issue({
        ...base,
        pointer,
        severity: "error",
        code: "RECIPE_RESULT",
        title: "缺少产物定义",
        message: "result 必须是包含 item 与 count 的对象。",
        suggestion: '补充 "result": { "item": "命名空间:物品ID", "count": 1 }。',
      }),
    );
    return;
  }
  if (typeof result.item !== "string" || !result.item.trim()) {
    issues.push(
      issue({
        ...base,
        pointer: pointerJoin(pointer, "item"),
        severity: "error",
        code: "RECIPE_RESULT",
        title: "缺少产物物品 ID",
        message: "result.item 必须是非空的物品 ID 字符串。",
        suggestion: "填写形如 myteam:ruby_sword 的产物 ID。",
      }),
    );
  } else {
    checkItemReference(result.item, pointerJoin(pointer, "item"), base, ctx, issues);
  }
  if (result.count !== undefined) {
    const count = result.count;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 64) {
      issues.push(
        issue({
          ...base,
          pointer: pointerJoin(pointer, "count"),
          severity: "error",
          code: "RECIPE_COUNT",
          title: "产物数量超出范围",
          message: `result.count 为 ${previewValue(count)}，必须是 1–64 的整数。`,
          suggestion: "将 count 修改为 1 到 64 之间的整数（默认 1）。",
        }),
      );
    }
  }
}

function validateShaped(
  body: JsonObject,
  root: string,
  base: IssueBase,
  ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  const patternPointer = pointerJoin(root, "pattern");
  const keyPointer = pointerJoin(root, "key");
  const pattern = body.pattern;
  let patternValid = true;

  if (
    !Array.isArray(pattern) ||
    pattern.length === 0 ||
    pattern.length > 3 ||
    pattern.some((row) => typeof row !== "string" || row.length === 0 || row.length > 3)
  ) {
    patternValid = false;
    issues.push(
      issue({
        ...base,
        pointer: patternPointer,
        severity: "error",
        code: "RECIPE_PATTERN",
        title: "合成图案 pattern 无效",
        message: "pattern 必须是 1–3 行、每行 1–3 个字符的字符串数组。",
        suggestion: '例如 ["A ", "BB"]；空格表示该格留空。',
      }),
    );
  } else if (!pattern.some((row) => /\S/.test(row as string))) {
    patternValid = false;
    issues.push(
      issue({
        ...base,
        pointer: patternPointer,
        severity: "error",
        code: "RECIPE_PATTERN",
        title: "合成图案没有材料",
        message: "pattern 中没有任何非空格字符，无法合成。",
        suggestion: "在 pattern 中放入材料符号，并在 key 中定义对应物品。",
      }),
    );
  }

  const symbols = new Set<string>();
  const key = body.key;
  if (!isPlainObject(key)) {
    issues.push(
      issue({
        ...base,
        pointer: keyPointer,
        severity: "error",
        code: "RECIPE_KEY",
        title: "缺少材料映射 key",
        message: "key 必须是对象，把 pattern 中的字符映射到物品。",
        suggestion: '例如 "key": { "A": { "item": "minecraft:diamond" } }。',
      }),
    );
  } else {
    for (const [symbol, entry] of Object.entries(key)) {
      symbols.add(symbol);
      const entryPointer = pointerJoin(keyPointer, symbol);
      if (symbol.length !== 1) {
        issues.push(
          issue({
            ...base,
            pointer: entryPointer,
            severity: "warning",
            code: "RECIPE_KEY_SYMBOL",
            title: "材料映射键不是单个字符",
            message: `key 中的「${symbol}」长度为 ${symbol.length}，pattern 按单字符匹配，无法引用它。`,
            suggestion: "把该键改为单个字符（如 A、B、#）。",
          }),
        );
      }
      const list = Array.isArray(entry) ? entry : [entry];
      if (list.length === 0) {
        issues.push(
          issue({
            ...base,
            pointer: entryPointer,
            severity: "error",
            code: "RECIPE_KEY",
            title: "材料映射为空",
            message: `key.${symbol} 不能是空数组。`,
            suggestion: '至少提供一个 { "item": "物品 ID" }。',
          }),
        );
        continue;
      }
      list.forEach((entryItem, index) => {
        const itemPointer = Array.isArray(entry)
          ? pointerJoin(entryPointer, index, "item")
          : pointerJoin(entryPointer, "item");
        if (
          isPlainObject(entryItem) &&
          typeof entryItem.tag === "string" &&
          entryItem.tag.trim() &&
          !("item" in entryItem)
        ) {
          issues.push(
            issue({
              ...base,
              pointer: entryPointer,
              severity: "info",
              code: "RECIPE_TAG_SELECTOR",
              title: "标签材料",
              message: `标签 ${entryItem.tag} 的实际匹配需在游戏内确认。`,
            }),
          );
          return;
        }
        if (
          !isPlainObject(entryItem) ||
          typeof entryItem.item !== "string" ||
          !entryItem.item.trim()
        ) {
          issues.push(
            issue({
              ...base,
              pointer: itemPointer,
              severity: "error",
              code: "RECIPE_KEY",
              title: "材料映射格式错误",
              message: `key.${symbol} 必须是 { "item": "物品 ID" } 或这类对象的数组，当前为${typeName(entryItem)}。`,
              suggestion: '改为 { "item": "minecraft:stick" } 这样的对象。',
            }),
          );
          return;
        }
        checkItemReference(entryItem.item, itemPointer, base, ctx, issues);
      });
    }
  }

  if (patternValid && Array.isArray(pattern)) {
    pattern.forEach((row, y) => {
      if (typeof row !== "string") return;
      for (let x = 0; x < row.length; x += 1) {
        const symbol = row.charAt(x);
        if (symbol === " " || symbols.has(symbol)) continue;
        issues.push(
          issue({
            ...base,
            pointer: pointerJoin(patternPointer, y),
            severity: "error",
            code: "RECIPE_PATTERN_KEY",
            title: "合成图案引用了未定义的材料符号",
            message: `pattern 第 ${y + 1} 行第 ${x + 1} 列的字符「${symbol}」没有在 key 中定义。`,
            suggestion: `在 key 中添加「${symbol}」对应的物品，或把该字符改为空格。`,
          }),
        );
      }
    });
    const usedSymbols = new Set<string>();
    for (const row of pattern) {
      if (typeof row !== "string") continue;
      for (let x = 0; x < row.length; x += 1) {
        const symbol = row.charAt(x);
        if (symbol !== " ") usedSymbols.add(symbol);
      }
    }
    for (const symbol of symbols) {
      if (symbol.length !== 1 || usedSymbols.has(symbol)) continue;
      issues.push(
        issue({
          ...base,
          pointer: pointerJoin(keyPointer, symbol),
          severity: "warning",
          code: "RECIPE_KEY_UNUSED",
          title: "材料映射未被使用",
          message: `key 中的符号「${symbol}」没有在 pattern 中使用，属于无效映射。`,
          suggestion: "删除该映射，或在 pattern 中使用它。",
        }),
      );
    }
  }

  validateResult(body, root, base, ctx, issues);
}

function validateShapeless(
  body: JsonObject,
  root: string,
  base: IssueBase,
  ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  const pointer = pointerJoin(root, "ingredients");
  const ingredients = body.ingredients;
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    issues.push(
      issue({
        ...base,
        pointer,
        severity: "error",
        code: "RECIPE_INGREDIENTS",
        title: "缺少合成材料",
        message: "ingredients 必须是非空数组。",
        suggestion: '例如 "ingredients": [{ "item": "minecraft:apple" }]。',
      }),
    );
  } else {
    ingredients.forEach((entry, index) => {
      const entryPointer = pointerJoin(pointer, index);
      if (
        isPlainObject(entry) &&
        typeof entry.tag === "string" &&
        entry.tag.trim() &&
        !("item" in entry)
      ) {
        issues.push(
          issue({
            ...base,
            pointer: entryPointer,
            severity: "info",
            code: "RECIPE_TAG_SELECTOR",
            title: "标签材料",
            message: `标签 ${entry.tag} 的实际匹配需在游戏内确认。`,
          }),
        );
        return;
      }
      if (!isPlainObject(entry) || typeof entry.item !== "string" || !entry.item.trim()) {
        issues.push(
          issue({
            ...base,
            pointer: entryPointer,
            severity: "error",
            code: "RECIPE_INGREDIENTS",
            title: "合成材料格式错误",
            message: `第 ${index + 1} 个材料必须是 { "item": "物品 ID" } 对象，当前为${typeName(entry)}。`,
            suggestion: '改为 { "item": "minecraft:apple" } 这样的对象。',
          }),
        );
        return;
      }
      checkItemReference(entry.item, pointerJoin(entryPointer, "item"), base, ctx, issues);
      const count = entry.count;
      if (
        count !== undefined &&
        (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 64)
      ) {
        issues.push(
          issue({
            ...base,
            pointer: pointerJoin(entryPointer, "count"),
            severity: "error",
            code: "RECIPE_COUNT",
            title: "材料数量超出范围",
            message: `第 ${index + 1} 个材料的 count 为 ${previewValue(count)}，必须是 1–64 的整数。`,
            suggestion: "将 count 修改为 1 到 64 之间的整数，或删除 count 使用默认值 1。",
          }),
        );
      }
    });
  }
  validateResult(body, root, base, ctx, issues);
}

function validateFurnace(
  body: JsonObject,
  root: string,
  base: IssueBase,
  ctx: RecipeValidationContext,
  issues: ValidationIssue[],
): void {
  const fields = [
    { field: "input", label: "熔炼原料", example: "minecraft:sand" },
    { field: "output", label: "熔炼产物", example: "minecraft:glass" },
  ] as const;
  for (const { field, label, example } of fields) {
    const pointer = pointerJoin(root, field);
    const value = body[field];
    if (typeof value !== "string" || !value.trim()) {
      issues.push(
        issue({
          ...base,
          pointer,
          severity: "error",
          code: "RECIPE_FURNACE_FIELD",
          title: `缺少${label}`,
          message: `${field} 必须是非空的物品 ID 字符串，当前为${typeName(value)}。`,
          suggestion: `填写形如 ${example} 的物品 ID。`,
        }),
      );
    } else {
      checkItemReference(value, pointer, base, ctx, issues);
    }
  }
}
