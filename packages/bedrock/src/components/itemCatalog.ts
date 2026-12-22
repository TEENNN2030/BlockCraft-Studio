export type ComponentCategory = "basic" | "combat" | "food" | "equipment" | "visual" | "behavior";

export const COMPONENT_CATEGORY_LABELS: Record<ComponentCategory, string> = {
  basic: "基础属性",
  combat: "战斗伤害",
  food: "食物消耗",
  equipment: "穿戴与工具",
  visual: "外观特效",
  behavior: "交互行为",
};

export interface ComponentFieldOption {
  value: string;
  label: string;
  description?: string;
}

export interface ComponentFieldSpec {
  /** Property key inside an object component, or "$value" for primitive components. */
  key: string;
  label: string;
  description: string;
  type:
    | "integer"
    | "number"
    | "boolean"
    | "string"
    | "enum"
    | "rules"
    | "block"
    | "entity"
    | "interaction";
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  options?: ComponentFieldOption[];
}

export interface BedrockComponentSpec {
  id: string;
  label: string;
  category: ComponentCategory;
  /** Plain Chinese explanation for non-technical creators and game designers. */
  summary: string;
  valueMode: "primitive" | "object";
  defaultValue: unknown;
  fields: ComponentFieldSpec[];
}

function field(
  key: string,
  label: string,
  type: ComponentFieldSpec["type"],
  description: string,
  max?: number,
): ComponentFieldSpec {
  return {
    key,
    label,
    type,
    description,
    required: [
      "destroy_speeds",
      "repair_items",
      "ammunition",
      "projectile_entity",
      "entity",
      "block",
      "tags",
      "sound_event",
    ].includes(key),
    ...(type === "integer" || type === "number" ? { min: 0, max } : {}),
  };
}
const swing = field("do_swing_animation", "挥手动画", "boolean", "投掷时播放挥手动作。");
export const ITEM_COMPONENT_CATALOG: readonly BedrockComponentSpec[] = [
  {
    id: "minecraft:digger",
    label: "挖掘工具",
    category: "equipment",
    valueMode: "object",
    summary: "为方块或方块标签设置挖掘速度。数值越大，破坏越快。",
    defaultValue: {
      use_efficiency: true,
      destroy_speeds: [{ block: "minecraft:stone", speed: 8 }],
    },
    fields: [
      field("use_efficiency", "效率附魔生效", "boolean", "允许效率附魔提高挖掘速度。"),
      field("destroy_speeds", "挖掘目标", "rules", "每项设置一种方块或标签的速度。"),
    ],
  },
  {
    id: "minecraft:repairable",
    label: "材料修复",
    category: "equipment",
    valueMode: "object",
    summary: "配置铁砧修复材料和耐久恢复量，需要同时设置耐久度。",
    defaultValue: { repair_items: [{ items: ["minecraft:iron_ingot"], repair_amount: 100 }] },
    fields: [field("repair_items", "修复材料", "rules", "同一行的材料共用恢复量。")],
  },
  {
    id: "minecraft:projectile",
    label: "弹射物",
    category: "combat",
    valueMode: "object",
    summary: "作为弹药发射或与投掷组件组合，指定生成的弹射物实体。",
    defaultValue: { projectile_entity: "minecraft:arrow", minimum_critical_power: 1 },
    fields: [
      field("projectile_entity", "弹射物实体", "entity", "需使用具有弹射物行为的实体。"),
      field("minimum_critical_power", "暴击所需力度", "number", "达到该力度时允许暴击。"),
    ],
  },
  {
    id: "minecraft:shooter",
    label: "远程发射器",
    category: "combat",
    valueMode: "object",
    summary: "为弓弩选择弹药，搭配使用时长和带弹射物组件的弹药。",
    defaultValue: {
      ammunition: [
        {
          item: "minecraft:arrow",
          search_inventory: true,
          use_in_creative: true,
          use_offhand: true,
        },
      ],
      max_draw_duration: 1,
      scale_power_by_draw_duration: true,
      charge_on_draw: false,
    },
    fields: [
      field("ammunition", "可用弹药", "rules", "按顺序查找弹药。"),
      field("max_draw_duration", "最大蓄力时间（秒）", "number", "达到最大力度需要的时间。"),
      field("scale_power_by_draw_duration", "蓄力增加力度", "boolean", "按拉弓时长计算力度。"),
      field("charge_on_draw", "拉弓时装填", "boolean", "拉弓时装填弹药。"),
    ],
  },
  {
    id: "minecraft:throwable",
    label: "可投掷",
    category: "combat",
    valueMode: "object",
    summary: "设置投掷力度和蓄力时间，需要同时添加弹射物组件。",
    defaultValue: {
      do_swing_animation: true,
      launch_power: 1,
      max_draw_duration: 0,
      max_launch_power: 1,
      min_draw_duration: 0,
      scale_power_by_draw_duration: false,
    },
    fields: [
      swing,
      field("launch_power", "初始力度", "number", "投掷的基础力度。"),
      field("max_launch_power", "最大力度", "number", "蓄力后的力度上限。"),
      field("min_draw_duration", "最短蓄力（秒）", "number", "允许投掷前的等待时间。"),
      field("max_draw_duration", "最长蓄力（秒）", "number", "蓄满所需时间。"),
      field("scale_power_by_draw_duration", "蓄力增加力度", "boolean", "根据蓄力时长调整力度。"),
    ],
  },
  {
    id: "minecraft:entity_placer",
    label: "实体放置",
    category: "behavior",
    valueMode: "object",
    summary: "使用物品生成实体，可限制允许使用和发射器放置的方块。",
    defaultValue: { entity: "minecraft:pig" },
    fields: [
      field("entity", "生成实体", "entity", "选择实体或填写实体 ID。"),
      field("use_on", "使用目标", "rules", "留空不限制。"),
      field("dispense_on", "发射器目标", "rules", "留空不限制。"),
    ],
  },
  {
    id: "minecraft:block_placer",
    label: "方块放置",
    category: "behavior",
    valueMode: "object",
    summary: "使用物品放置指定方块，可限制放置表面。",
    defaultValue: { block: "minecraft:stone" },
    fields: [
      field("block", "放置方块", "block", "选择原版或项目方块。"),
      field("use_on", "使用目标", "rules", "留空不限制。"),
    ],
  },
  {
    id: "minecraft:tags",
    label: "物品标签",
    category: "basic",
    valueMode: "object",
    summary: "给物品添加标签，方便按类别匹配材料。",
    defaultValue: { tags: ["myteam:material"] },
    fields: [field("tags", "标签", "rules", "填写带命名空间的标签。")],
  },
  {
    id: "minecraft:record",
    label: "音乐唱片",
    category: "behavior",
    valueMode: "object",
    summary: "在唱片机中播放已经注册的音乐事件。",
    defaultValue: { sound_event: "record.cat", duration: 185, comparator_signal: 2 },
    fields: [
      field("sound_event", "音效事件", "string", "填写音效事件名称，例如 record.cat。"),
      field("duration", "时长（秒）", "number", "音轨播放时间。"),
      field("comparator_signal", "比较器信号", "integer", "红石信号强度，范围 0–15。", 15),
    ],
  },
  {
    id: "minecraft:interact_button",
    label: "移动端交互按钮",
    category: "behavior",
    valueMode: "primitive",
    summary: "控制触屏交互按钮，支持默认按钮和自定义文字。",
    defaultValue: true,
    fields: [field("$value", "交互按钮", "interaction", "配置触屏按钮显示方式。")],
  },
  {
    id: "minecraft:liquid_clipped",
    label: "液体交互",
    category: "behavior",
    valueMode: "primitive",
    summary: "控制物品使用时是否能选中液体方块。",
    defaultValue: true,
    fields: [field("$value", "选中液体", "boolean", "启用后可瞄准水和岩浆等液体。")],
  },
  {
    id: "minecraft:max_stack_size",
    label: "最大堆叠数",
    category: "basic",
    summary: "控制单个背包格子最多可以叠加存放多少个该物品。",
    valueMode: "primitive",
    defaultValue: 64,
    fields: [
      {
        key: "$value",
        label: "最大堆叠数量",
        description: "范围 1~64，超过 1 的物品通常不应再配置耐久度。",
        type: "integer",
        min: 1,
        max: 64,
        step: 1,
        unit: "个",
      },
    ],
  },
  {
    id: "minecraft:damage",
    label: "近战攻击伤害",
    category: "combat",
    summary: "手持该物品攻击生物时造成的额外近战伤害值。",
    valueMode: "primitive",
    defaultValue: 6,
    fields: [
      {
        key: "$value",
        label: "伤害数值",
        description: "整数值，越大单次攻击扣血越多。",
        type: "integer",
        min: 0,
        max: 32767,
        step: 1,
        unit: "点",
      },
    ],
  },
  {
    id: "minecraft:durability",
    label: "耐久度",
    category: "equipment",
    summary: "让物品具有损耗机制，使用、攻击或防御时会消耗耐久，归零后损毁。",
    valueMode: "object",
    defaultValue: { max_durability: 500 },
    fields: [
      {
        key: "max_durability",
        required: true,
        label: "最大耐久值",
        description: "物品在完全损坏前可承受的损耗次数。",
        type: "integer",
        min: 1,
        max: 100000,
        step: 10,
        unit: "点",
      },
    ],
  },
  {
    id: "minecraft:hand_equipped",
    label: "武器手持姿态",
    category: "visual",
    summary: "决定角色拿在手上时的渲染方式：开启后像剑/镐一样斜握，关闭则像普通材料/苹果。",
    valueMode: "primitive",
    defaultValue: true,
    fields: [
      {
        key: "$value",
        label: "启用武器/工具握持姿态",
        description: "开启后第一人称与第三人称都会按工具角度手持。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:glint",
    label: "附魔流光特效",
    category: "visual",
    summary: "无需真正附魔，直接让物品图标和模型表面泛起紫色附魔流光动画。",
    valueMode: "primitive",
    defaultValue: true,
    fields: [
      {
        key: "$value",
        label: "显示紫色流光",
        description: "开启后物品始终带有附魔发光效果。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:rarity",
    label: "稀有度名称颜色",
    category: "visual",
    summary: "决定物品名称在背包和物品栏中显示的品质颜色。",
    valueMode: "primitive",
    defaultValue: "rare",
    fields: [
      {
        key: "$value",
        label: "稀有度等级",
        description: "仅影响名称颜色和品质感，不直接改动战斗数值。",
        type: "enum",
        options: [
          { value: "common", label: "普通（白色）" },
          { value: "uncommon", label: "罕见（黄色）" },
          { value: "rare", label: "稀有（青色）" },
          { value: "epic", label: "史诗（紫色）" },
        ],
      },
    ],
  },
  {
    id: "minecraft:food",
    label: "食物属性",
    category: "food",
    summary: "让物品可以被玩家食用并恢复饥饿值与饱和度。",
    valueMode: "object",
    defaultValue: {
      nutrition: 6,
      saturation_modifier: 0.6,
      can_always_eat: false,
    },
    fields: [
      {
        key: "nutrition",
        required: true,
        label: "回复饥饿值",
        description: "食用后恢复的饥饿点数（2 点 = 1 个鸡腿图标）。",
        type: "integer",
        min: 0,
        max: 20,
        step: 1,
        unit: "点",
      },
      {
        key: "saturation_modifier",
        label: "饱和度倍率",
        description: "决定食用后的抗饿持久度倍率。",
        type: "number",
        min: 0,
        max: 5,
        step: 0.1,
      },
      {
        key: "can_always_eat",
        label: "满饥饿度也可食用",
        description: "开启后即使饥饿条已满也能吃。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:use_modifiers",
    label: "使用动作与时长",
    category: "food",
    summary: "设定玩家长按右键使用物品（吃食物、蓄力、施法）所需时间及期间移速。",
    valueMode: "object",
    defaultValue: {
      use_duration: 1.6,
      movement_modifier: 0.35,
    },
    fields: [
      {
        key: "use_duration",
        label: "使用耗时",
        description: "玩家按住使用键持续多少秒后触发完成。",
        type: "number",
        min: 0,
        max: 60,
        step: 0.1,
        unit: "秒",
      },
      {
        key: "movement_modifier",
        label: "使用期间移速倍率",
        description: "0~1 之间，1 为全速移动，0 为原地定身。",
        type: "number",
        min: 0,
        max: 1,
        step: 0.05,
      },
    ],
  },
  {
    id: "minecraft:use_animation",
    label: "使用动画类型",
    category: "visual",
    summary: "长按使用物品时播放的手部动作和声音表现。",
    valueMode: "primitive",
    defaultValue: "eat",
    fields: [
      {
        key: "$value",
        label: "动画风格",
        description: "决定玩家长按使用该物品时的视角动作。",
        type: "enum",
        options: [
          { value: "eat", label: "进食（eat）" },
          { value: "drink", label: "饮用（drink）" },
          { value: "bow", label: "拉弓（bow）" },
          { value: "crossbow", label: "弩蓄力（crossbow）" },
          { value: "block", label: "格挡（block）" },
          { value: "spear", label: "投掷蓄力（spear）" },
          { value: "brush", label: "刷子（brush）" },
          { value: "spyglass", label: "望远镜（spyglass）" },
        ],
      },
    ],
  },
  {
    id: "minecraft:cooldown",
    label: "使用冷却（CD）",
    category: "behavior",
    summary: "每次使用后进入冷却时间，防止技能道具或消耗品被无限连点。",
    valueMode: "object",
    defaultValue: {
      category: "custom_skill",
      duration: 3,
    },
    fields: [
      {
        key: "category",
        required: true,
        label: "冷却分组名",
        description: "英文标识，同一分组的多个物品会共享冷却计时。",
        type: "string",
        placeholder: "例如：fire_staff",
      },
      {
        key: "duration",
        label: "冷却时长",
        description: "使用一次后需要等待多少秒才能再次触发。",
        type: "number",
        min: 0.1,
        required: true,
        max: 3600,
        step: 0.5,
        unit: "秒",
      },
    ],
  },
  {
    id: "minecraft:wearable",
    label: "可穿戴护甲",
    category: "equipment",
    summary: "允许将物品穿在角色的装备槽位上，并提供护甲防御值。",
    valueMode: "object",
    defaultValue: {
      slot: "slot.armor.chest",
      protection: 6,
    },
    fields: [
      {
        key: "slot",
        label: "穿戴槽位",
        required: true,
        description: "决定该装备能穿在身体哪个部位。",
        type: "enum",
        options: [
          { value: "slot.armor.head", label: "头部（头盔）" },
          { value: "slot.armor.chest", label: "胸部（胸甲）" },
          { value: "slot.armor.legs", label: "腿部（护腿）" },
          { value: "slot.armor.feet", label: "脚部（靴子）" },
          { value: "slot.weapon.offhand", label: "副手槽位" },
        ],
      },
      {
        key: "protection",
        label: "护甲防御值",
        description: "装备后提供的护甲点数（2 点 = 1 个完整护甲图标）。",
        type: "integer",
        min: 0,
        max: 30,
        step: 1,
        unit: "点",
      },
    ],
  },
  {
    id: "minecraft:enchantable",
    label: "允许附魔",
    category: "equipment",
    summary: "允许该物品在附魔台和铁砧上获得对应类别的原版附魔。",
    valueMode: "object",
    defaultValue: {
      slot: "sword",
      value: 14,
    },
    fields: [
      {
        key: "slot",
        label: "可附魔类别",
        required: true,
        description: "决定附魔台会给它刷出哪一类附魔（如锋利、效率、保护）。",
        type: "enum",
        options: [
          { value: "sword", label: "剑类（锋利/击退/火焰附加等）" },
          { value: "pickaxe", label: "镐类（效率/时运/精准采集等）" },
          { value: "axe", label: "斧类" },
          { value: "shovel", label: "铲类" },
          { value: "bow", label: "弓类" },
          { value: "armor_head", label: "头盔类" },
          { value: "armor_torso", label: "胸甲类" },
          { value: "armor_legs", label: "护腿类" },
          { value: "armor_feet", label: "靴子类" },
          { value: "all", label: "通用（所有附魔）" },
        ],
      },
      {
        key: "value",
        label: "附魔亲和度",
        description: "数值越高在附魔台越容易抽到高等级与多条附魔。",
        type: "integer",
        min: 1,
        required: true,
        max: 100,
        step: 1,
      },
    ],
  },
  {
    id: "minecraft:fuel",
    label: "熔炉燃料",
    category: "behavior",
    summary: "让物品可以放进熔炉燃料格作为燃料燃烧。",
    valueMode: "object",
    defaultValue: {
      duration: 80,
    },
    fields: [
      {
        key: "duration",
        label: "燃烧时长",
        description: "单个物品在熔炉内持续燃烧的秒数（每 10 秒烧制 1 个产物）。",
        type: "number",
        min: 0.05,
        required: true,
        max: 10000,
        step: 5,
        unit: "秒",
      },
    ],
  },
  {
    id: "minecraft:allow_off_hand",
    label: "允许放入副手",
    category: "behavior",
    summary: "开启后玩家可以把该物品放进左手（副手）装备槽。",
    valueMode: "primitive",
    defaultValue: true,
    fields: [
      {
        key: "$value",
        label: "可装备于副手",
        description: "关闭则只能放主手或普通背包格。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:can_destroy_in_creative",
    label: "创造模式破坏方块",
    category: "behavior",
    summary: "控制玩家在创造模式手持该物品左键时，是否会直接敲碎方块。",
    valueMode: "primitive",
    defaultValue: false,
    fields: [
      {
        key: "$value",
        label: "允许在创造模式敲碎方块",
        description: "关闭后创造模式手持左键不会敲碎方块。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:should_despawn",
    label: "掉落物自动消失",
    category: "behavior",
    summary: "控制该物品掉在地上 5 分钟后是否会被系统自动清理消失。",
    valueMode: "primitive",
    defaultValue: false,
    fields: [
      {
        key: "$value",
        label: "5 分钟后自动消失",
        description: "关闭后掉在地上不会因超时而清除。",
        type: "boolean",
      },
    ],
  },
  {
    id: "minecraft:icon",
    label: "贴图图标键名",
    category: "basic",
    summary: "指定该物品在背包中使用的贴图名称，必须已在 RP/textures/item_texture.json 注册。",
    valueMode: "primitive",
    defaultValue: "myteam_item",
    fields: [
      {
        key: "$value",
        label: "图标键名（texture_data key）",
        description: "与资源包 item_texture.json 中的键名保持完全一致。",
        type: "string",
        placeholder: "例如：myteam_ruby_sword",
      },
    ],
  },
  {
    id: "minecraft:display_name",
    label: "显示名称键",
    category: "basic",
    summary: "绑定物品的显示名称，既可填本地化键（如 item.xxx.name），也可直接填纯文本。",
    valueMode: "object",
    defaultValue: {
      value: "item.myteam:custom.name",
    },
    fields: [
      {
        key: "value",
        label: "名称文本或语言键",
        description: "填 item.命名空间:id.name 时会自动读取多语言翻译。",
        type: "string",
        required: true,
        placeholder: "item.myteam:ruby_sword.name",
      },
    ],
  },
];

const catalogMap = new Map<string, BedrockComponentSpec>(
  ITEM_COMPONENT_CATALOG.map((spec) => [spec.id, spec]),
);

export function getItemComponentSpec(componentId: string): BedrockComponentSpec | undefined {
  return catalogMap.get(componentId);
}
