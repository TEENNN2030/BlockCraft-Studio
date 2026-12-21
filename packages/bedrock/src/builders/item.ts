import {
  NAMESPACE_REGEX,
  PLACEHOLDER_PNG_BASE64,
  SHORT_NAME_REGEX,
  TARGET_FORMAT_VERSION,
} from "../constants.js";
import type { ItemDefinitionInput } from "../types.js";
import type { VirtualFileSystem } from "../vfs.js";

interface ItemTextureAtlas {
  resource_pack_name: string;
  texture_name: string;
  texture_data: Record<string, { textures: string }>;
}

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
  const textureKey = `${input.namespace}_${input.id}`;
  const textureAtlasPath = `textures/items/${input.id}`;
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

  vfs.writeJson(itemPath, itemJson);

  // Sync RP/textures/item_texture.json
  const atlas = vfs.readJson<ItemTextureAtlas>("RP/textures/item_texture.json") ?? {
    resource_pack_name: input.namespace,
    texture_name: "atlas.items",
    texture_data: {},
  };
  atlas.texture_data[textureKey] = { textures: textureAtlasPath };
  vfs.writeJson("RP/textures/item_texture.json", atlas);

  // Write placeholder texture if requested and missing
  if (input.createPlaceholderTexture !== false && !vfs.has(textureFilePath)) {
    vfs.writeBase64(textureFilePath, PLACEHOLDER_PNG_BASE64);
  }

  // Sync localization files
  const langKey = `item.${identifier}.name`;
  const zhLang = vfs.readText("RP/texts/zh_CN.lang") ?? "";
  vfs.writeText("RP/texts/zh_CN.lang", upsertLangEntry(zhLang, langKey, input.displayNameZh));

  const enLang = vfs.readText("RP/texts/en_US.lang") ?? "";
  vfs.writeText(
    "RP/texts/en_US.lang",
    upsertLangEntry(enLang, langKey, input.displayNameEn ?? input.displayNameZh),
  );

  return { identifier, itemPath, textureKey, textureFilePath };
}
