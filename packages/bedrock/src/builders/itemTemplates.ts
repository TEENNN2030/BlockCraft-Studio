import { getItemComponentSpec } from "../components/itemCatalog.js";
import { type ItemMenuCategory, setItemComponent } from "../components/itemEditor.js";
import type { VirtualFileSystem } from "../vfs.js";
import { addItemToVfs } from "./item.js";

export type ItemTemplateId =
  | "weapon_sword"
  | "food_consumable"
  | "armor_piece"
  | "skill_gadget"
  | "fuel_material"
  | "blank_item";

export interface ItemTemplateSpec {
  id: ItemTemplateId;
  name: string;
  tagline: string;
  description: string;
  defaultCategory: Exclude<ItemMenuCategory, "none">;
  defaultIdSuggestion: string;
  defaultNameZhSuggestion: string;
  presetComponents: Record<string, unknown>;
}

export const ITEM_TEMPLATES: readonly ItemTemplateSpec[] = [
  {
    id: "weapon_sword",
    name: "近战武器",
    tagline: "剑 / 刀 / 战斧",
    description: "预置近战伤害、耐久度、武器握持姿态、附魔槽位，并关闭创造模式误拆方块。",
    defaultCategory: "equipment",
    defaultIdSuggestion: "flame_sword",
    defaultNameZhSuggestion: "烈焰长剑",
    presetComponents: {
      "minecraft:max_stack_size": 1,
      "minecraft:damage": 8,
      "minecraft:durability": { max_durability: 1000 },
      "minecraft:hand_equipped": true,
      "minecraft:can_destroy_in_creative": false,
      "minecraft:enchantable": { slot: "sword", value: 14 },
    },
  },
  {
    id: "food_consumable",
    name: "食物消耗品",
    tagline: "料理 / 果实 / 补给",
    description: "预置饱食度恢复、长按进食耗时与进食动画，直接可吃。",
    defaultCategory: "nature",
    defaultIdSuggestion: "magic_apple",
    defaultNameZhSuggestion: "魔力苹果",
    presetComponents: {
      "minecraft:max_stack_size": 64,
      "minecraft:food": {
        nutrition: 6,
        saturation_modifier: 0.6,
        can_always_eat: false,
      },
      "minecraft:use_modifiers": {
        use_duration: 1.6,
        movement_modifier: 0.35,
      },
      "minecraft:use_animation": "eat",
    },
  },
  {
    id: "armor_piece",
    name: "穿戴护甲",
    tagline: "头盔 / 胸甲 / 护腿 / 靴子",
    description: "预置装备槽位、护甲防御值、耐久度与附魔能力，可在可视化面板切换穿戴部位。",
    defaultCategory: "equipment",
    defaultIdSuggestion: "crystal_chestplate",
    defaultNameZhSuggestion: "水晶胸甲",
    presetComponents: {
      "minecraft:max_stack_size": 1,
      "minecraft:durability": { max_durability: 600 },
      "minecraft:wearable": {
        slot: "slot.armor.chest",
        protection: 6,
      },
      "minecraft:enchantable": { slot: "armor_torso", value: 12 },
    },
  },
  {
    id: "skill_gadget",
    name: "技能道具",
    tagline: "法杖 / 卷轴 / 冷却物品",
    description: "预置稀有度颜色、附魔流光、手持姿态与使用冷却（CD），适合特殊能力道具。",
    defaultCategory: "items",
    defaultIdSuggestion: "blink_staff",
    defaultNameZhSuggestion: "闪现法杖",
    presetComponents: {
      "minecraft:max_stack_size": 1,
      "minecraft:hand_equipped": true,
      "minecraft:glint": true,
      "minecraft:rarity": "rare",
      "minecraft:cooldown": {
        category: "custom_skill",
        duration: 5,
      },
      "minecraft:use_modifiers": {
        use_duration: 0.5,
        movement_modifier: 0.8,
      },
    },
  },
  {
    id: "fuel_material",
    name: "材料 / 燃料",
    tagline: "矿石 / 合成素材 / 熔炉燃料",
    description: "预置 64 堆叠与熔炉燃烧时长，适合矿物、精华或高能燃料。",
    defaultCategory: "items",
    defaultIdSuggestion: "ember_crystal",
    defaultNameZhSuggestion: "余烬结晶",
    presetComponents: {
      "minecraft:max_stack_size": 64,
      "minecraft:fuel": { duration: 80 },
    },
  },
  {
    id: "blank_item",
    name: "空白物品",
    tagline: "从零自由组合组件",
    description: "仅生成基础图标、名称与堆叠数，进入编辑页后再按需自行添加组件。",
    defaultCategory: "items",
    defaultIdSuggestion: "custom_item",
    defaultNameZhSuggestion: "自定义物品",
    presetComponents: {
      "minecraft:max_stack_size": 64,
    },
  },
];

const templateMap = new Map<ItemTemplateId, ItemTemplateSpec>(
  ITEM_TEMPLATES.map((tpl) => [tpl.id, tpl]),
);

export function getItemTemplate(id: ItemTemplateId): ItemTemplateSpec {
  const tpl = templateMap.get(id);
  if (!tpl) {
    throw new Error(`Unknown item template: "${id}"`);
  }
  return tpl;
}

export interface CreateItemFromTemplateInput {
  templateId: ItemTemplateId;
  namespace: string;
  id: string;
  displayNameZh: string;
  displayNameEn?: string;
}

export function createItemFromTemplate(
  vfs: VirtualFileSystem,
  input: CreateItemFromTemplateInput,
): {
  identifier: string;
  itemPath: string;
  textureKey: string;
  textureFilePath: string;
} {
  const tpl = getItemTemplate(input.templateId);
  const created = addItemToVfs(vfs, {
    namespace: input.namespace,
    id: input.id,
    displayNameZh: input.displayNameZh,
    displayNameEn: input.displayNameEn,
    category: tpl.defaultCategory,
    maxStackSize:
      typeof tpl.presetComponents["minecraft:max_stack_size"] === "number"
        ? tpl.presetComponents["minecraft:max_stack_size"]
        : 64,
  });

  for (const [componentId, presetValue] of Object.entries(tpl.presetComponents)) {
    if (componentId === "minecraft:max_stack_size") continue;
    let value = structuredClone(presetValue);
    if (
      componentId === "minecraft:cooldown" &&
      value &&
      typeof value === "object" &&
      "category" in value
    ) {
      value = {
        ...(value as Record<string, unknown>),
        category: `${input.namespace}_${input.id}`,
      };
    }
    setItemComponent(vfs, created.itemPath, componentId, value);
  }

  return created;
}

export function getTemplateComponentLabels(tpl: ItemTemplateSpec): string[] {
  return Object.keys(tpl.presetComponents).map((compId) => {
    const spec = getItemComponentSpec(compId);
    return spec ? spec.label : compId.replace(/^minecraft:/, "");
  });
}
