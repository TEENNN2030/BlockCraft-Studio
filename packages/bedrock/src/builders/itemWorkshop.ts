import {
  listRegisteredItems,
  updateItemMeta,
  type RegisteredItemSummary,
} from "../components/itemEditor.js";
import { IDENTIFIER_REGEX, NAMESPACE_REGEX } from "../constants.js";
import {
  readRecipe,
  recipeItemId,
  writeRecipe,
  emptyRecipe,
  isRecipeFilePath,
} from "../recipes.js";
import type { VirtualFileSystem } from "../vfs.js";
import { addItemToVfs } from "./item.js";

type Data = Record<string, unknown>;
type Definition = { "minecraft:item": { description: { identifier: string }; components: Data } };
export interface ItemPreset {
  name: string;
  definition: Definition;
}
export function itemPreset(vfs: VirtualFileSystem, path: string, name: string): ItemPreset {
  const definition = vfs.readJson<Definition>(path);
  if (!definition?.["minecraft:item"]?.description?.identifier)
    throw new Error("请先修复物品定义。");
  return { name, definition };
}
function create(
  vfs: VirtualFileSystem,
  namespace: string,
  id: string,
  name: string,
  english: string | undefined,
  components: Data,
  original?: Definition,
) {
  const key = namespace + "_" + id;
  const atlas = vfs.readJson<{ texture_data: Data }>("RP/textures/item_texture.json");
  if (
    vfs.has("BP/items/" + id + ".json") ||
    listRegisteredItems(vfs).some((i) => i.identifier === namespace + ":" + id)
  )
    throw new Error("物品已存在，请更换 ID。" + id);
  if (vfs.has("RP/textures/items/" + id + ".png") || atlas?.texture_data?.[key])
    throw new Error("贴图或图标键已存在，请更换 ID。" + id);
  const created = addItemToVfs(vfs, {
    namespace,
    id,
    displayNameZh: name,
    displayNameEn: english,
    category: "equipment",
  });
  const file = vfs.readJson<Definition>(created.itemPath)!;
  const body = file["minecraft:item"];
  if (original) {
    const source = original["minecraft:item"];
    body.description = { ...source.description, identifier: created.identifier };
    body.components = {
      "minecraft:icon": body.components["minecraft:icon"],
      "minecraft:display_name": body.components["minecraft:display_name"],
    };
    const cooldown = components["minecraft:cooldown"] as { category?: string } | undefined;
    if (cooldown?.category === source.description.identifier.replace(":", "_"))
      components["minecraft:cooldown"] = { ...cooldown, category: key };
  }
  body.components = {
    ...components,
    ...body.components,
    "minecraft:max_stack_size":
      components["minecraft:max_stack_size"] ?? body.components["minecraft:max_stack_size"] ?? 64,
  };
  vfs.writeJson(
    created.itemPath,
    original ? { ...original, "minecraft:item": { ...original["minecraft:item"], ...body } } : file,
  );
  return created;
}
export function fromPreset(
  vfs: VirtualFileSystem,
  preset: ItemPreset,
  namespace: string,
  id: string,
  name: string,
  en?: string,
) {
  const definition = structuredClone(preset.definition);
  return create(
    vfs,
    namespace,
    id,
    name,
    en,
    definition["minecraft:item"].components ?? {},
    definition,
  );
}
export function copyItem(
  vfs: VirtualFileSystem,
  item: RegisteredItemSummary,
  namespace: string,
  id: string,
  name: string,
  en: string,
  texture: boolean,
  recipes: boolean,
) {
  const target = fromPreset(
    vfs,
    itemPreset(vfs, item.path, name),
    namespace,
    id,
    name,
    en || undefined,
  );
  if (texture && item.iconBase64) vfs.writeBase64(target.textureFilePath, item.iconBase64);
  if (recipes) {
    let n = 0;
    for (const path of vfs.listFiles("BP/recipes/").filter(isRecipeFilePath)) {
      const raw = vfs.readText(path)!;
      let recipe;
      try {
        recipe = readRecipe(raw);
      } catch {
        continue;
      }
      if (recipe.output !== item.identifier) continue;
      recipe.identifier = target.identifier + (++n === 1 ? "" : "_" + n);
      recipe.output = target.identifier;
      const newPath = writeRecipe(vfs, recipe);
      const updated = vfs.readJson<Record<string, Data>>(newPath)!;
      const old = JSON.parse(raw);
      for (const key of Object.keys(updated)) {
        if (!key.startsWith("minecraft:recipe_")) continue;
        const body = updated[key]!;
        old[key] = {
          ...old[key],
          ...body,
          description: { ...old[key].description, identifier: recipe.identifier },
        };
      }
      vfs.writeJson(newPath, old);
    }
  }
  return target.itemPath;
}

export interface BatchChanges {
  damage?: number;
  durability?: number;
  rarity?: string;
  namespace?: string;
  from: string;
  to: string;
}
export function batchItems(
  vfs: VirtualFileSystem,
  selected: RegisteredItemSummary[],
  changes: BatchChanges,
) {
  if (changes.namespace && !NAMESPACE_REGEX.test(changes.namespace))
    throw new Error("命名空间须以小写字母开头，长度 2–32，只含小写字母、数字和下划线。");
  const ids = new Set(listRegisteredItems(vfs).map((i) => i.identifier));
  const replacements = new Map<string, string>();
  for (const item of selected) {
    const { identifier, path } = item;
    if (changes.namespace) {
      const next = changes.namespace + ":" + identifier.split(":")[1];
      if (next !== identifier) {
        if (!IDENTIFIER_REGEX.test(next) || ids.has(next))
          throw new Error("目标 ID 无效或重复：" + next);
        ids.add(next);
        replacements.set(identifier, next);
      }
    }
    if (changes.from || changes.to) {
      const name = item.displayNameZh || item.displayNameEn || identifier.split(":")[1]!;
      if (name.startsWith(changes.from))
        updateItemMeta(vfs, path, { displayNameZh: changes.to + name.slice(changes.from.length) });
    }
    const file = vfs.readJson<Definition>(path)!;
    const components = (file["minecraft:item"].components ??= {});
    if (changes.damage !== undefined) components["minecraft:damage"] = changes.damage;
    if (changes.durability !== undefined) {
      components["minecraft:durability"] = {
        ...(components["minecraft:durability"] as Data),
        max_durability: changes.durability,
      };
      components["minecraft:max_stack_size"] = 1;
    }
    if (changes.rarity) components["minecraft:rarity"] = changes.rarity;
    vfs.writeJson(path, file);
  }
  if (!replacements.size) return;
  const keys = new Map(
    Array.from(replacements, ([a, b]) => ["item." + a + ".name", "item." + b + ".name"]),
  );
  for (const path of vfs.listFiles()) {
    if (/^RP\/texts\/.+\.lang$/.test(path)) {
      const original = vfs.readText(path)!;
      const existing = new Set(original.split(/\r?\n/).map((line) => line.split("=")[0]));
      for (const [from, to] of keys)
        if (existing.has(from) && existing.has(to)) throw new Error("语言键已存在：" + to);
      const updated = original.replace(/^[^=\r\n]+(?==)/gm, (k) => keys.get(k) ?? k);
      if (updated !== original) vfs.writeText(path, updated);
    } else if (/^BP\/(items|recipes)\/.+\.json$/.test(path)) {
      const raw = vfs.readText(path)!;
      const updated = raw.replace(/"([^"\\\r\n]*)"/g, (full, s: string) => {
        const next = keys.get(s) ?? replacements.get(s);
        return next ? JSON.stringify(next) : full;
      });
      if (updated !== raw) {
        const file = JSON.parse(updated);
        if (isRecipeFilePath(path)) {
          const original = JSON.parse(raw);
          for (const key of Object.keys(file))
            if (key.startsWith("minecraft:recipe_") && file[key]?.description)
              file[key].description.identifier = original[key].description.identifier;
        }
        vfs.writeJson(path, file);
      }
    }
  }
}

export const gearParts = [
  { id: "sword", name: "剑", pattern: [" M ", " M ", " S "], slot: "sword" },
  { id: "pickaxe", name: "镐", pattern: ["MMM", " S ", " S "], slot: "pickaxe", tag: "stone" },
  { id: "axe", name: "斧", pattern: ["MM ", "MS ", " S "], slot: "axe", tag: "wood" },
  { id: "shovel", name: "锹", pattern: [" M ", " S ", " S "], slot: "shovel", tag: "dirt" },
  {
    id: "helmet",
    name: "头盔",
    pattern: ["MMM", "M M"],
    slot: "armor_head",
    armor: "head",
    protection: 3,
  },
  {
    id: "chestplate",
    name: "胸甲",
    pattern: ["M M", "MMM", "MMM"],
    slot: "armor_torso",
    armor: "chest",
    protection: 8,
  },
  {
    id: "leggings",
    name: "护腿",
    pattern: ["MMM", "M M", "M M"],
    slot: "armor_legs",
    armor: "legs",
    protection: 6,
  },
  {
    id: "boots",
    name: "靴子",
    pattern: ["M M", "M M"],
    slot: "armor_feet",
    armor: "feet",
    protection: 3,
  },
];
export interface GearOptions {
  prefix: string;
  name: string;
  material: string;
  parts: string[];
  damage: number;
  speed: number;
  durability: number;
  recipes: boolean;
}
export function createGear(vfs: VirtualFileSystem, namespace: string, options: GearOptions) {
  const { prefix, name, material, parts, damage, durability, speed } = options;
  if (!recipeItemId.test(material)) throw new Error("请填写带命名空间的材料 ID。");
  if (!name.trim() || !parts.length) throw new Error("请填写套装名称并选择部件。");
  for (const part of gearParts.filter((p) => parts.includes(p.id))) {
    const id = prefix + "_" + part.id;
    const components: Data = {
      "minecraft:max_stack_size": 1,
      "minecraft:durability": { max_durability: durability },
      "minecraft:repairable": {
        repair_items: [
          { items: [material], repair_amount: Math.max(1, Math.floor(durability / 4)) },
        ],
      },
      "minecraft:enchantable": { slot: part.slot, value: 12 },
    };
    if (part.armor)
      components["minecraft:wearable"] = {
        slot: "slot.armor." + part.armor,
        protection: part.protection,
      };
    else {
      components["minecraft:hand_equipped"] = true;
      components["minecraft:damage"] = damage;
      if (part.tag)
        components["minecraft:digger"] = {
          use_efficiency: true,
          destroy_speeds: [{ block: { tags: "q.any_tag('" + part.tag + "')" }, speed }],
        };
    }
    const target = create(vfs, namespace, id, name + part.name, undefined, components);
    if (options.recipes) {
      const recipe = emptyRecipe(namespace, target.identifier);
      for (const [y, row] of part.pattern.entries())
        for (const [x, ch] of Array.from(row).entries())
          recipe.slots[3 * y + x] = ch === "M" ? material : ch === "S" ? "minecraft:stick" : "";
      writeRecipe(vfs, recipe);
    }
  }
}
