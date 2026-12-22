import { languageFile, itemNameKey as nameKey } from "./components/language.js";
import { editableAtlas, writeItemTextureAtlas } from "./components/textureAtlas.js";
import { deleteTextureAsset, planTextureCleanup } from "./components/textureLibrary.js";
import { IDENTIFIER_REGEX, NAMESPACE_REGEX, SHORT_NAME_REGEX } from "./constants.js";
import { ReferenceEdits } from "./referenceEdits.js";
import {
  type ProjectReferences,
  type Resource,
  buildReferences,
  replaceItemReferences,
} from "./references.js";
import type { VirtualFileSystem } from "./vfs.js";

export interface ResourceImpact {
  manual: string[];
  references: number;
}

function localItem(index: ProjectReferences, path: string) {
  const item = index.byPath.get(path)?.find((n) => n.kind === "item");
  if (!item || item.status !== "local")
    throw new Error(`请先修复缺失、损坏或重复的物品定义：${path}`);
  return item;
}

/** Shared by individual rename, batch edits, and project namespace migration.
 * Keys are paths, not strings to search for. Only definitions and typed edges
 * from this exact snapshot can be rewritten. */
export function changeIdentifiers(
  vfs: VirtualFileSystem,
  targets: ReadonlyMap<string, string>,
): ResourceImpact {
  const index = buildReferences(vfs);
  const nodes = [...index.nodes.values()];
  const manual = new Set(index.unchecked);
  const reserved = new Set(nodes.map((n) => `${n.kind}:${n.id}`));
  const edits = new ReferenceEdits();
  const translations = new Map<string, string>();
  let references = 0;
  for (const [path, next] of targets) {
    const node = index.byPath.get(path)?.[0];
    if (
      !node ||
      !node.pointer ||
      (node.kind !== "item" && node.kind !== "recipe") ||
      node.status !== "local" ||
      index.skipped.includes(path)
    ) {
      throw new Error(`无法唯一定位定义：${path}`);
    }
    if (next === node.id) continue;
    const [namespace, short] = next.split(":");
    if (
      !namespace ||
      namespace === "minecraft" ||
      !NAMESPACE_REGEX.test(namespace) ||
      !short ||
      (node.kind === "item"
        ? !IDENTIFIER_REGEX.test(next) || !SHORT_NAME_REGEX.test(short)
        : !/^[a-z0-9_]+:[a-z0-9_.-]+$/.test(next))
    )
      throw new Error(`无效的目标标识符：${next}`);
    const claim = `${node.kind}:${next}`;
    if (reserved.has(claim) || (node.kind === "item" && reserved.has(`block:${next}`)))
      throw new Error(`目标标识符已被占用或引用：${next}`);
    reserved.add(claim);
    edits.add(path, node.pointer, node.id, next);
    if (node.kind === "recipe") continue;
    for (const link of node.incoming) {
      const owner = index.nodes.get(link.from)?.path;
      if (!owner) continue;
      if (!link.editable) {
        manual.add(owner);
        continue;
      }
      edits.add(owner, link.pointer, node.id, next);
      references++;
    }
    const oldKey = nameKey(node.id);
    const newKey = nameKey(next);
    if (reserved.has(`language:${newKey}`))
      throw new Error(`目标语言键已存在或已被引用：${newKey}`);
    const raw = vfs.readJson<{ "minecraft:item"?: { components?: Record<string, unknown> } }>(path);
    const display = raw?.["minecraft:item"]?.components?.["minecraft:display_name"];
    const ptr = "/minecraft:item/components/minecraft:display_name";
    if (display === oldKey) edits.add(path, ptr, oldKey, newKey);
    else if (
      display &&
      typeof display === "object" &&
      "value" in display &&
      display.value === oldKey
    )
      edits.add(path, `${ptr}/value`, oldKey, newKey);
    // Do not rename someone else's custom translation or remove a shared key.
    if (
      display === undefined ||
      display === oldKey ||
      (display && typeof display === "object" && "value" in display && display.value === oldKey)
    ) {
      translations.set(oldKey, newKey);
    }
  }
  const langs = new Map<string, string>();
  for (const path of vfs.listFiles().filter((p) => languageFile.test(p))) {
    if (vfs.getEntry(path)?.kind === "binary") {
      manual.add(path);
      continue;
    }
    const text = vfs.readText(path) ?? "";
    const seen = new Set<string>();
    const updated = text.replace(
      /^([ \t]*)([^#=\s]+)([ \t]*=[^\r\n]*)/gm,
      (line, indent, key, tail) => {
        const target = translations.get(key);
        if (!target) return line;
        if (seen.has(key)) throw new Error(`语言键重复：${path} · ${key}`);
        seen.add(key);
        const shared = index.byPath
          .get(path)
          ?.find((n) => n.id === key)
          ?.incoming.some((link) => {
            const source = index.nodes.get(link.from);
            return !source || nameKey(source.id) !== key || !targets.has(link.from);
          });
        const replacement = `${indent}${target}${tail}`;
        return shared
          ? `${line}${text.includes("\r\n") ? "\r\n" : "\n"}${replacement}`
          : replacement;
      },
    );
    if (updated !== text) langs.set(path, updated);
  }
  edits.apply(vfs);
  for (const [path, text] of langs) vfs.writeText(path, text);
  return { manual: [...manual], references };
}

export function migrateNamespace(vfs: VirtualFileSystem, from: string, to: string) {
  if (!NAMESPACE_REGEX.test(from) || !NAMESPACE_REGEX.test(to) || to === "minecraft")
    throw new Error("命名空间无效。");
  const index = buildReferences(vfs);
  const targets = new Map<string, string>();
  for (const node of index.nodes.values()) {
    if (
      !node.path ||
      !["item", "recipe"].includes(node.kind) ||
      index.skipped.includes(node.path) ||
      !node.id.startsWith(`${from}:`)
    )
      continue;
    targets.set(node.path, to + node.id.slice(from.length));
  }
  return changeIdentifiers(vfs, targets);
}

export function renameItemIdentifier(
  vfs: VirtualFileSystem,
  path: string,
  namespace: string,
  shortId: string,
) {
  const next = `${namespace}:${shortId}`;
  const target = `${path.slice(0, path.lastIndexOf("/") + 1)}${shortId}.json`;
  if (
    !SHORT_NAME_REGEX.test(shortId) ||
    !NAMESPACE_REGEX.test(namespace) ||
    namespace === "minecraft"
  )
    throw new Error("请填写有效的命名空间和物品 ID。");
  const current = localItem(buildReferences(vfs), path);
  if (current.id === next) return { path, manual: [], references: 0 };
  if (target !== path && vfs.has(target)) throw new Error(`目标文件已存在：${target}`);
  return vfs.transaction((draft) => {
    const input = draft.getEntry(path);
    if (input?.kind !== "text") throw new Error(`无法读取物品：${path}`);
    const impact = changeIdentifiers(draft, new Map([[path, next]]));
    if (target !== path) {
      const content = draft.readText(path);
      if (content === undefined) throw new Error("物品文件已丢失。");
      draft.writeText(target, content);
      draft.delete(path);
    }
    return { ...impact, path: target };
  });
}

export interface DeleteOptions {
  replacement?: string;
  recipes?: string[];
  cleanup?: boolean;
  allowUnresolved?: boolean;
}

function associatedAssets(index: ProjectReferences, item: Resource) {
  const icons = new Set<string>();
  const png = new Set<string>();
  for (const edge of item.outgoing) {
    const icon = index.nodes.get(edge.to);
    if (icon?.kind !== "icon") continue;
    icons.add(icon.id);
    for (const texture of icon.outgoing) {
      const path = index.nodes.get(texture.to)?.path;
      if (path) png.add(path);
    }
  }
  return { icons, png };
}

/** Stage substitute/remove/cleanup as one operation. Never sweep unrelated orphans. */
export function removeItemSafely(
  vfs: VirtualFileSystem,
  path: string,
  options: DeleteOptions = {},
) {
  const index = buildReferences(vfs);
  const source = localItem(index, path);
  const links = source.incoming.filter((l) => l.from !== source.key);
  const manual = new Set(index.skipped);
  for (const link of links) if (!link.editable) manual.add(link.from);
  // A known missing asset may be resolved manually, but unknown files are never
  // grounds for deleting a translation or an image.
  if (options.cleanup && index.unchecked.length)
    throw new Error("存在未全面检查的文件，不能同时清理关联资源。");
  if (manual.size && !options.allowUnresolved)
    throw new Error("存在未解析文件或只读引用，请先核对影响范围。");
  const recipes = new Set(options.recipes);
  for (const recipe of recipes) {
    if (
      !links.some(
        (l) => l.editable && l.from === recipe && index.nodes.get(recipe)?.kind === "recipe",
      )
    )
      throw new Error(`不能移除无关配方：${recipe}`);
  }
  if (!options.replacement && links.some((l) => l.editable && !recipes.has(l.from)))
    throw new Error("仍有配方或组件引用此物品，请替换引用或选择关联配方。");
  return vfs.transaction((draft) => {
    if (options.replacement)
      replaceItemReferences(draft, index, source, localItem(index, options.replacement));
    for (const recipe of recipes) draft.delete(recipe);
    draft.delete(path);
    if (!options.cleanup) return;
    const { icons, png } = associatedAssets(index, source);
    const plan = planTextureCleanup(draft);
    if (plan.blocked || manual.size) throw new Error("存在无法判断的引用，不能同时清理关联资源。");
    const after = buildReferences(draft);
    const key = nameKey(source.id);
    for (const lang of after.nodes.values()) {
      if (
        lang.kind !== "language" ||
        lang.id !== key ||
        !lang.path ||
        lang.incoming.length ||
        draft.getEntry(lang.path)?.kind !== "text"
      )
        continue;
      const text = draft.readText(lang.path) ?? "";
      draft.writeText(
        lang.path,
        text.replace(/^[ \t]*([^#=\s]+)[ \t]*=[^\r\n]*(?:\r?\n|$)/gm, (line, k) =>
          k === key ? "" : line,
        ),
      );
    }
    for (const asset of plan.orphanAssets) {
      if (asset.path && png.has(asset.path) && asset.atlasKeys.every((k) => icons.has(k)))
        deleteTextureAsset(draft, asset.id);
    }
    const atlas = editableAtlas(draft);
    let changed = false;
    for (const entry of plan.staleAtlasKeys) {
      if (icons.has(entry.key) && Object.hasOwn(atlas.texture_data, entry.key)) {
        Reflect.deleteProperty(atlas.texture_data, entry.key);
        changed = true;
      }
    }
    if (changed) writeItemTextureAtlas(draft, atlas);
  });
}
