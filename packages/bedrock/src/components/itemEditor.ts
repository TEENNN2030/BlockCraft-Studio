import { buildReferences } from "../references.js";
import type { VirtualFileSystem } from "../vfs.js";
import { displayNameValue, itemNameKey, readTranslation, writeTranslation } from "./language.js";
import {
  atlasEntryTexturePaths,
  extractIconKey,
  readItemTextureAtlas,
  textureVfsPath,
} from "./textureAtlas.js";

export type ItemMenuCategory = "equipment" | "items" | "nature" | "construction" | "none";

export interface ParsedItemDocument {
  path: string;
  formatVersion: string;
  identifier: string;
  menuCategory: ItemMenuCategory;
  components: Record<string, unknown>;
  displayNameZh: string;
  displayNameEn: string;
}

export interface RegisteredItemSummary {
  path: string;
  identifier: string;
  displayNameZh: string;
  displayNameEn: string;
  menuCategory: ItemMenuCategory;
  components: Record<string, unknown>;
  iconKey?: string;
  texturePath?: string;
  iconBase64?: string;
  parseError?: string;
}

interface RawItemFile {
  format_version?: string;
  "minecraft:item"?: {
    description?: {
      identifier?: string;
      menu_category?: {
        category?: ItemMenuCategory;
      };
    };
    components?: Record<string, unknown>;
  };
}

export function isItemFilePath(path: string | null | undefined): path is string {
  return Boolean(path?.startsWith("BP/items/") && path.endsWith(".json"));
}

export function parseItemDocument(
  vfs: VirtualFileSystem,
  path: string,
): { ok: true; doc: ParsedItemDocument } | { ok: false; error: string } {
  const rawText = vfs.readText(path);
  if (rawText === undefined) {
    return { ok: false, error: `File not found: ${path}` };
  }

  let parsed: RawItemFile;
  try {
    parsed = JSON.parse(rawText) as RawItemFile;
  } catch (err) {
    return {
      ok: false,
      error: `JSON 语法错误，请先在代码视图修复：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const itemBlock = parsed?.["minecraft:item"];
  const identifier = itemBlock?.description?.identifier;
  if (!itemBlock || typeof identifier !== "string" || !identifier) {
    return { ok: false, error: "缺少 minecraft:item.description.identifier 字段" };
  }

  const langKey =
    displayNameValue(itemBlock.components?.["minecraft:display_name"]) || itemNameKey(identifier);
  const zhVal = readTranslation(vfs.readText("RP/texts/zh_CN.lang"), langKey);
  const enVal = readTranslation(vfs.readText("RP/texts/en_US.lang"), langKey);
  const literal =
    zhVal === undefined && enVal === undefined && !langKey.startsWith("item.") ? langKey : "";

  return {
    ok: true,
    doc: {
      path,
      formatVersion: parsed.format_version ?? "1.21.50",
      identifier,
      menuCategory: itemBlock.description?.menu_category?.category ?? "items",
      components: { ...(itemBlock.components ?? {}) },
      displayNameZh: zhVal ?? literal,
      displayNameEn: enVal ?? literal,
    },
  };
}

function readRawItemOrThrow(vfs: VirtualFileSystem, path: string): RawItemFile {
  const raw = vfs.readJson<RawItemFile>(path);
  if (!raw || !raw["minecraft:item"]) {
    throw new Error(`Invalid Bedrock item JSON at "${path}"`);
  }
  return raw;
}

export function setItemComponent(
  vfs: VirtualFileSystem,
  path: string,
  componentId: string,
  value: unknown,
): void {
  const raw = readRawItemOrThrow(vfs, path);
  const itemBlock = raw["minecraft:item"];
  if (!itemBlock) return;
  if (!itemBlock.components) {
    itemBlock.components = {};
  }
  itemBlock.components[componentId] = structuredClone(value);
  vfs.writeJson(path, raw);
}

export function removeItemComponent(
  vfs: VirtualFileSystem,
  path: string,
  componentId: string,
): void {
  const raw = readRawItemOrThrow(vfs, path);
  const components = raw["minecraft:item"]?.components;
  if (!components || !(componentId in components)) return;
  delete components[componentId];
  vfs.writeJson(path, raw);
}

export function updateItemMeta(
  vfs: VirtualFileSystem,
  path: string,
  patch: {
    menuCategory?: ItemMenuCategory;
    displayNameZh?: string;
    displayNameEn?: string;
  },
): void {
  const raw = readRawItemOrThrow(vfs, path);
  const itemBlock = raw["minecraft:item"];
  const identifier = itemBlock?.description?.identifier;
  if (!itemBlock || !identifier) {
    throw new Error(`Item at "${path}" is missing identifier`);
  }

  if (patch.displayNameZh !== undefined || patch.displayNameEn !== undefined) {
    for (const file of ["RP/texts/zh_CN.lang", "RP/texts/en_US.lang"]) {
      if (vfs.getEntry(file)?.kind === "binary") throw new Error(`请先修复语言文件编码：${file}`);
    }
  }
  if (patch.menuCategory !== undefined) {
    if (!itemBlock.description) {
      itemBlock.description = { identifier };
    }
    itemBlock.description.menu_category = {
      ...(itemBlock.description.menu_category ?? {}),
      category: patch.menuCategory,
    };
    vfs.writeJson(path, raw);
  }

  if (patch.displayNameZh === undefined && patch.displayNameEn === undefined) return;
  itemBlock.components ??= {};
  const components = itemBlock.components;
  const display = components["minecraft:display_name"];
  const candidate = itemNameKey(identifier);
  const current = parseItemDocument(vfs, path);
  const previous = displayNameValue(components["minecraft:display_name"]);
  const graph = buildReferences(vfs);
  const occupied = new Set(
    [...graph.nodes.values()]
      .filter(
        (n) =>
          n.kind === "language" &&
          (n.incoming.some((l) => l.from !== path) ||
            (n.path && n.id !== previous && previous !== undefined)),
      )
      .map((n) => n.id),
  );
  let langKey =
    previous &&
    (previous === candidate || /^item\..+\.name$/.test(previous)) &&
    !occupied.has(previous)
      ? previous
      : candidate;
  for (let i = 2; occupied.has(langKey); i++) langKey = `item.${identifier}_${i}.name`;
  if (previous !== langKey) {
    // Detach imported/shared names instead of editing another item's translations.
    components["minecraft:display_name"] = {
      ...(display && typeof display === "object" ? display : {}),
      value: langKey,
    };
    vfs.writeJson(path, raw);
  }
  const fallback = previous && previous !== langKey && current.ok ? current.doc : undefined;
  for (const [locale, value] of [
    ["zh_CN", patch.displayNameZh ?? fallback?.displayNameZh],
    ["en_US", patch.displayNameEn ?? fallback?.displayNameEn],
  ] as const) {
    if (value === undefined) continue;
    const file = `RP/texts/${locale}.lang`;
    vfs.writeText(file, writeTranslation(vfs.readText(file) ?? "", langKey, value));
  }
}

export function listRegisteredItems(
  vfs: VirtualFileSystem,
  itemPath?: string,
): RegisteredItemSummary[] {
  const textureData = readItemTextureAtlas(vfs).texture_data;

  const summaries: RegisteredItemSummary[] = [];

  for (const path of itemPath ? [itemPath] : vfs.listFiles("BP/items/")) {
    if (!path.endsWith(".json")) continue;

    const parsed = parseItemDocument(vfs, path);
    if (!parsed.ok) {
      summaries.push({
        path,
        identifier: path.replace(/^BP\/items\//, "").replace(/\.json$/, ""),
        displayNameZh: "",
        displayNameEn: "",
        menuCategory: "none",
        components: {},
        parseError: parsed.error,
      });
      continue;
    }

    const { doc } = parsed;
    const iconKey = extractIconKey(doc.components["minecraft:icon"]);
    let texturePath: string | undefined;
    let iconBase64: string | undefined;

    if (iconKey) {
      const [rawTex] = atlasEntryTexturePaths(textureData[iconKey]);
      if (rawTex) {
        texturePath = textureVfsPath(rawTex);
        const entry = vfs.getEntry(texturePath);
        if (entry?.kind === "binary") {
          iconBase64 = entry.base64;
        }
      }
    }

    summaries.push({
      path: doc.path,
      identifier: doc.identifier,
      displayNameZh: doc.displayNameZh,
      displayNameEn: doc.displayNameEn,
      menuCategory: doc.menuCategory,
      components: doc.components,
      iconKey,
      texturePath,
      iconBase64,
    });
  }

  return summaries;
}

export function deleteItemFile(vfs: VirtualFileSystem, path: string): boolean {
  if (!isItemFilePath(path)) return false;
  const node = buildReferences(vfs).byPath.get(path)?.[0];
  if (node?.incoming.some((link) => link.from !== node.key))
    throw new Error("该物品仍被引用，请先替换引用或处理关联配方。");
  return vfs.delete(path);
}
