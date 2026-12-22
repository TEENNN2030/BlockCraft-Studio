import {
  atlasEntryTexturePaths,
  editableAtlas,
  extractIconKey,
  textureVfsPath,
} from "../components/textureAtlas.js";
import {
  NAMESPACE_REGEX,
  PLACEHOLDER_PNG_BASE64,
  SHORT_NAME_REGEX,
  TARGET_FORMAT_VERSION,
} from "../constants.js";
import type { ItemDefinitionInput } from "../types.js";
import type { VirtualFileSystem } from "../vfs.js";

function upsertLangEntry(existing: string, key: string, value: string): string {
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

export function addItemToVfs(
  vfs: VirtualFileSystem,
  input: ItemDefinitionInput,
): {
  identifier: string;
  itemPath: string;
  textureKey: string;
  textureFilePath: string;
} {
  if (!NAMESPACE_REGEX.test(input.namespace)) {
    throw new Error(`Invalid namespace: "${input.namespace}"`);
  }
  if (!SHORT_NAME_REGEX.test(input.id)) {
    throw new Error(`Invalid item id: "${input.id}"`);
  }

  const identifier = `${input.namespace}:${input.id}`;
  const itemPath = `BP/items/${input.id}.json`;
  if (vfs.has(itemPath)) throw new Error(`物品文件已存在：${itemPath}`);
  const atlas = editableAtlas(vfs, input.namespace);
  const reservedKeys = new Set(Object.keys(atlas.texture_data));
  const reservedPaths = new Set(
    Object.values(atlas.texture_data).flatMap((entry) =>
      atlasEntryTexturePaths(entry).map(textureVfsPath),
    ),
  );
  const langKey = `item.${identifier}.name`;
  for (const path of vfs.listFiles("BP/items/")) {
    if (!/\.json$/i.test(path)) continue;
    const doc = vfs.readJson<{
      "minecraft:item"?: {
        description?: { identifier?: string };
        components?: Record<string, unknown>;
      };
    }>(path)?.["minecraft:item"];
    if (doc?.description?.identifier === identifier)
      throw new Error(`物品 ${identifier} 已存在于 ${path}`);
    const key = extractIconKey(doc?.components?.["minecraft:icon"]);
    if (key) reservedKeys.add(key);
    const display = doc?.components?.["minecraft:display_name"] as { value?: string } | undefined;
    if (display?.value === langKey) throw new Error(`名称键 ${langKey} 已被 ${path} 使用。`);
  }
  const zhLang = vfs.readText("RP/texts/zh_CN.lang") ?? "";
  const enLang = vfs.readText("RP/texts/en_US.lang") ?? "";
  if (
    [zhLang, enLang].some((text) =>
      text.split(/\r?\n/).some((line) => line.startsWith(`${langKey}=`)),
    )
  ) {
    throw new Error(`语言文件已有名称键 ${langKey}，请更换 ID 或先整理语言文件。`);
  }
  // A new item must neither redirect an existing key nor adopt somebody else's PNG.
  const base = `${input.namespace}_${input.id}`;
  let textureKey = base;
  for (let i = 2; reservedKeys.has(textureKey); i++) textureKey = `${base}_${i}`;
  let textureAtlasPath = `textures/items/${input.id}`;
  for (
    let i = 2;
    vfs.has(`RP/${textureAtlasPath}.png`) || reservedPaths.has(`RP/${textureAtlasPath}.png`);
    i++
  ) {
    textureAtlasPath = `textures/items/${input.id}_${i}`;
  }
  const textureFilePath = `RP/${textureAtlasPath}.png`;

  const components: Record<string, unknown> = {
    "minecraft:icon": textureKey,
    "minecraft:display_name": {
      value: `item.${identifier}.name`,
    },
    "minecraft:max_stack_size": input.maxStackSize ?? 64,
  };

  if (input.damage !== undefined && input.damage > 0) {
    components["minecraft:damage"] = input.damage;
  }
  if (input.durability !== undefined && input.durability > 0) {
    components["minecraft:durability"] = {
      max_durability: input.durability,
    };
  }
  if (input.handEquipped) {
    components["minecraft:hand_equipped"] = true;
  }

  const itemJson = {
    format_version: TARGET_FORMAT_VERSION,
    "minecraft:item": {
      description: {
        identifier,
        menu_category: {
          category: input.category ?? "items",
        },
      },
      components,
    },
  };

  // No files are changed until all collision and format checks above pass.
  atlas.texture_data[textureKey] = { textures: textureAtlasPath };
  vfs.writeJson(itemPath, itemJson);
  vfs.writeJson("RP/textures/item_texture.json", atlas);

  // Write placeholder texture if requested and missing
  if (input.createPlaceholderTexture !== false && !vfs.has(textureFilePath)) {
    vfs.writeBase64(textureFilePath, PLACEHOLDER_PNG_BASE64);
  }

  // Sync localization files
  vfs.writeText("RP/texts/zh_CN.lang", upsertLangEntry(zhLang, langKey, input.displayNameZh));
  vfs.writeText(
    "RP/texts/en_US.lang",
    upsertLangEntry(enLang, langKey, input.displayNameEn ?? input.displayNameZh),
  );

  return { identifier, itemPath, textureKey, textureFilePath };
}
