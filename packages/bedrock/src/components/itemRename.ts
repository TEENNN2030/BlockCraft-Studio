import { NAMESPACE_REGEX, SHORT_NAME_REGEX } from "../constants.js";
import type { VirtualFileSystem } from "../vfs.js";
import { isItemFilePath, parseItemDocument } from "./itemEditor.js";

export interface RenameItemResult {
  /** New VFS path of the item file (BP/items/<shortId>.json). */
  path: string;
  identifier: string;
  /** Number of recipe files whose item references were updated. */
  updatedRecipes: number;
}

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

/**
 * Rewrites item references inside a recipe document (result, ingredients, key
 * entries and furnace input/output). Recipe IDs themselves are left untouched.
 */
export function replaceRecipeItemReferences(doc: unknown, from: string, to: string): boolean {
  const file = asObject(doc);
  if (!file) return false;
  let changed = false;

  const swapItemField = (entry: unknown) => {
    const obj = asObject(entry);
    if (obj?.item === from) {
      obj.item = to;
      changed = true;
    }
  };

  for (const [key, value] of Object.entries(file)) {
    if (!key.startsWith("minecraft:recipe_")) continue;
    const body = asObject(value);
    if (!body) continue;

    swapItemField(body.result);
    if (Array.isArray(body.ingredients)) {
      for (const entry of body.ingredients) {
        if (Array.isArray(entry)) {
          for (const option of entry) swapItemField(option);
        } else {
          swapItemField(entry);
        }
      }
    }
    const keyMap = asObject(body.key);
    if (keyMap) {
      for (const entry of Object.values(keyMap)) {
        if (Array.isArray(entry)) {
          for (const option of entry) swapItemField(option);
        } else {
          swapItemField(entry);
        }
      }
    }
    if (body.input === from) {
      body.input = to;
      changed = true;
    }
    if (body.output === from) {
      body.output = to;
      changed = true;
    }
  }
  return changed;
}

/**
 * Changes an item's identifier (namespace + short id) and keeps its related
 * data in sync: file name, `minecraft:display_name` language key, `.lang`
 * entries and recipe item references. Other references (e.g. scripts) are not
 * rewritten and will be surfaced by validation.
 */
export function renameItemIdentifier(
  vfs: VirtualFileSystem,
  path: string,
  nextNamespace: string,
  nextShortId: string,
): RenameItemResult {
  if (!isItemFilePath(path)) {
    throw new Error("只能修改物品文件（BP/items/*.json）的标识符。");
  }
  if (!NAMESPACE_REGEX.test(nextNamespace)) {
    throw new Error("命名空间格式错误：需 2–32 位小写字母、数字或下划线，并以字母开头。");
  }
  if (!SHORT_NAME_REGEX.test(nextShortId)) {
    throw new Error("物品 ID 格式错误：需以小写字母开头，只能包含小写字母、数字和下划线。");
  }
  const parsed = parseItemDocument(vfs, path);
  if (!parsed.ok) throw new Error(parsed.error);

  const oldIdentifier = parsed.doc.identifier;
  const nextIdentifier = `${nextNamespace}:${nextShortId}`;
  const nextPath = `BP/items/${nextShortId}.json`;
  if (nextPath === path && nextIdentifier === oldIdentifier) {
    return { path, identifier: oldIdentifier, updatedRecipes: 0 };
  }
  if (nextPath !== path && vfs.has(nextPath)) {
    throw new Error(`已存在物品文件 ${nextPath}，请更换物品 ID。`);
  }

  for (const other of vfs.listFiles("BP/items/")) {
    if (other === path || !other.endsWith(".json")) continue;
    const text = vfs.readText(other);
    if (!text) continue;
    try {
      const raw = JSON.parse(text) as {
        "minecraft:item"?: { description?: { identifier?: unknown } };
      };
      if (raw["minecraft:item"]?.description?.identifier === nextIdentifier) {
        throw new Error(`标识符 ${nextIdentifier} 已被 ${other} 使用。`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("标识符")) throw error;
    }
  }

  const raw = vfs.readJson<Record<string, JsonObject>>(path);
  if (!raw) throw new Error(`找不到物品文件 ${path}。`);
  const item = asObject(raw["minecraft:item"]);
  const description = asObject(item?.description);
  if (!item || !description) throw new Error(`物品文件 ${path} 缺少 minecraft:item.description。`);
  description.identifier = nextIdentifier;

  const oldKey = `item.${oldIdentifier}.name`;
  const nextKey = `item.${nextIdentifier}.name`;
  const components = asObject(item.components);
  const displayName = asObject(components?.["minecraft:display_name"]);
  if (displayName?.value === oldKey) displayName.value = nextKey;

  for (const langPath of [
    "RP/texts/zh_CN.lang",
    "RP/texts/en_US.lang",
    "BP/texts/zh_CN.lang",
    "BP/texts/en_US.lang",
  ]) {
    const text = vfs.readText(langPath);
    if (text === undefined) continue;
    const updated = text
      .split(/\r?\n/)
      .map((line) =>
        line.startsWith(`${oldKey}=`) ? `${nextKey}=${line.slice(oldKey.length + 1)}` : line,
      )
      .join("\n");
    if (updated !== text) vfs.writeText(langPath, updated);
  }

  let updatedRecipes = 0;
  for (const recipePath of vfs.listFiles("BP/recipes/")) {
    if (!recipePath.endsWith(".json")) continue;
    let doc: unknown;
    try {
      doc = vfs.readJson(recipePath);
    } catch {
      continue;
    }
    if (replaceRecipeItemReferences(doc, oldIdentifier, nextIdentifier)) {
      vfs.writeJson(recipePath, doc);
      updatedRecipes += 1;
    }
  }

  if (nextPath !== path) {
    vfs.writeJson(nextPath, raw);
    vfs.delete(path);
  } else {
    vfs.writeJson(path, raw);
  }
  return { path: nextPath, identifier: nextIdentifier, updatedRecipes };
}
