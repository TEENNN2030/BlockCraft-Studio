import { itemNameKey, writeTranslation } from "../components/language.js";
import {
  atlasEntryTexturePaths,
  editableAtlas,
  textureVfsPath,
} from "../components/textureAtlas.js";
import {
  NAMESPACE_REGEX,
  PLACEHOLDER_PNG_BASE64,
  SHORT_NAME_REGEX,
  TARGET_FORMAT_VERSION,
} from "../constants.js";
import { buildReferences } from "../references.js";
import type { ItemDefinitionInput } from "../types.js";
import type { VirtualFileSystem } from "../vfs.js";

export function addItemToVfs(
  vfs: VirtualFileSystem,
  input: ItemDefinitionInput,
): {
  identifier: string;
  itemPath: string;
  textureKey: string;
  textureFilePath: string;
} {
  if (!NAMESPACE_REGEX.test(input.namespace) || input.namespace === "minecraft") {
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
  const langKey = itemNameKey(identifier);
  const index = buildReferences(vfs);
  const unreadable = index.skipped.find((p) => p.startsWith("BP/items/"));
  if (unreadable) throw new Error(`请先修复 ${unreadable}，以便检查 ID 冲突。`);
  for (const node of index.nodes.values()) {
    if (node.path && (node.kind === "item" || node.kind === "block") && node.id === identifier)
      throw new Error(`物品 ${identifier} 已存在于 ${node.path}`);
    if (node.kind === "icon") reservedKeys.add(node.id);
    if (node.kind === "language" && node.id === langKey)
      throw new Error(`名称键 ${langKey} 已存在或已被引用。`);
  }
  const zhLang = vfs.readText("RP/texts/zh_CN.lang") ?? "";
  const enLang = vfs.readText("RP/texts/en_US.lang") ?? "";
  for (const path of ["RP/texts/zh_CN.lang", "RP/texts/en_US.lang"]) {
    if (vfs.getEntry(path)?.kind === "binary")
      throw new Error(`语言文件无法按 UTF-8 读取：${path}`);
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
      value: langKey,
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
  vfs.writeText("RP/texts/zh_CN.lang", writeTranslation(zhLang, langKey, input.displayNameZh));
  vfs.writeText(
    "RP/texts/en_US.lang",
    writeTranslation(enLang, langKey, input.displayNameEn ?? input.displayNameZh),
  );

  return { identifier, itemPath, textureKey, textureFilePath };
}
