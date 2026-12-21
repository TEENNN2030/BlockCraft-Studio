import type { VirtualFileSystem } from "../vfs.js";
import {
  extractIconKey as extractItemIconKey,
  readItemTextureAtlas,
  writeItemTextureAtlas,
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

function readLangValue(langText: string | undefined, key: string): string | undefined {
  if (!langText) return undefined;
  const prefix = `${key}=`;
  for (const line of langText.split(/\r?\n/)) {
    if (line.startsWith(prefix)) {
      return line.slice(prefix.length);
    }
  }
  return undefined;
}

function upsertLangLine(existing: string, key: string, value: string): string {
  const lines = existing
    .split(/\r?\n/)
    .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ""));
  const prefix = `${key}=`;
  const nextLine = `${prefix}${value}`;
  const foundIdx = lines.findIndex((line) => line.startsWith(prefix));
  if (foundIdx >= 0) {
    lines[foundIdx] = nextLine;
  } else {
    lines.push(nextLine);
  }
  return `${lines.join("\n")}\n`;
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

  const itemBlock = parsed["minecraft:item"];
  const identifier = itemBlock?.description?.identifier;
  if (!itemBlock || !identifier) {
    return { ok: false, error: "缺少 minecraft:item.description.identifier 字段" };
  }

  const langKey = `item.${identifier}.name`;
  const zhVal = readLangValue(vfs.readText("RP/texts/zh_CN.lang"), langKey) ?? "";
  const enVal = readLangValue(vfs.readText("RP/texts/en_US.lang"), langKey) ?? "";

  return {
    ok: true,
    doc: {
      path,
      formatVersion: parsed.format_version ?? "1.21.50",
      identifier,
      menuCategory: itemBlock.description?.menu_category?.category ?? "items",
      components: { ...(itemBlock.components ?? {}) },
      displayNameZh: zhVal,
      displayNameEn: enVal,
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

  const langKey = `item.${identifier}.name`;
  if (patch.displayNameZh !== undefined || patch.displayNameEn !== undefined) {
    // Items imported without a display_name component still get one once the
    // user edits a name in the visual editor.
    if (!itemBlock.components) itemBlock.components = {};
    if (!("minecraft:display_name" in itemBlock.components)) {
      itemBlock.components["minecraft:display_name"] = { value: langKey };
      vfs.writeJson(path, raw);
    }
  }
  if (patch.displayNameZh !== undefined) {
    const zh = vfs.readText("RP/texts/zh_CN.lang") ?? "";
    vfs.writeText("RP/texts/zh_CN.lang", upsertLangLine(zh, langKey, patch.displayNameZh));
  }
  if (patch.displayNameEn !== undefined) {
    const en = vfs.readText("RP/texts/en_US.lang") ?? "";
    vfs.writeText("RP/texts/en_US.lang", upsertLangLine(en, langKey, patch.displayNameEn));
  }
}

export function listRegisteredItems(
  vfs: VirtualFileSystem,
  itemPath?: string,
): RegisteredItemSummary[] {
  let textureData: Record<string, { textures?: string | string[] }> = {};
  try {
    const atlas = vfs.readJson<{
      texture_data?: Record<string, { textures?: string | string[] }>;
    }>("RP/textures/item_texture.json");
    textureData = atlas?.texture_data ?? {};
  } catch {
    textureData = {};
  }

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
    const iconKey = extractItemIconKey(doc.components["minecraft:icon"]);
    let texturePath: string | undefined;
    let iconBase64: string | undefined;

    if (iconKey) {
      const atlasEntry = textureData[iconKey];
      const rawTex = Array.isArray(atlasEntry?.textures)
        ? atlasEntry.textures[0]
        : atlasEntry?.textures;
      if (rawTex) {
        texturePath = /\.png$/i.test(rawTex) ? `RP/${rawTex}` : `RP/${rawTex}.png`;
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
  let iconKey: string | undefined;
  try {
    const parsed = parseItemDocument(vfs, path);
    if (parsed.ok) iconKey = extractItemIconKey(parsed.doc.components["minecraft:icon"]);
  } catch {
    iconKey = undefined;
  }
  const deleted = vfs.delete(path);
  // Remove the atlas entry left behind when no other item uses the same icon key.
  // The PNG file itself is kept; zero-reference files are cleaned up explicitly.
  if (deleted && iconKey) {
    try {
      const atlas = readItemTextureAtlas(vfs);
      if (iconKey in atlas.texture_data) {
        let stillUsed = false;
        for (const other of vfs.listFiles("BP/items/")) {
          if (!other.endsWith(".json")) continue;
          const parsed = parseItemDocument(vfs, other);
          if (parsed.ok && extractItemIconKey(parsed.doc.components["minecraft:icon"]) === iconKey) {
            stillUsed = true;
            break;
          }
        }
        if (!stillUsed) {
          delete atlas.texture_data[iconKey];
          writeItemTextureAtlas(vfs, atlas);
        }
      }
    } catch {
      // Ignore malformed atlas files; the validator will surface them.
    }
  }
  return deleted;
}
