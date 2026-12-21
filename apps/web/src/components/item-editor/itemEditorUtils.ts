import {
  type BedrockComponentSpec,
  COMPONENT_CATEGORY_LABELS,
  type ComponentCategory,
  type ComponentFieldSpec,
  type ItemMenuCategory,
  type ValidationIssue,
  getItemComponentSpec,
} from "@mc-studio/bedrock";

export const IDENTITY_COMPONENT_IDS = ["minecraft:icon", "minecraft:display_name"] as const;

export function isIdentityComponent(componentId: string): boolean {
  return componentId === "minecraft:icon" || componentId === "minecraft:display_name";
}

const COMPONENT_POINTER_BASE = "/minecraft:item/components";

/** JSON Pointer for a component or one of its fields (matches the P0 validator). */
export function componentPointer(componentId: string, fieldKey?: string): string {
  const base = `${COMPONENT_POINTER_BASE}/${componentId}`;
  if (!fieldKey || fieldKey === "$value") return base;
  return `${base}/${fieldKey}`;
}

export function issuesForComponent(
  issues: ValidationIssue[],
  path: string,
  componentId: string,
): ValidationIssue[] {
  const base = componentPointer(componentId);
  return issues.filter(
    (issue) =>
      issue.path === path &&
      (issue.component === componentId ||
        issue.pointer === base ||
        (issue.pointer?.startsWith(`${base}/`) ?? false)),
  );
}

export function issuesForField(
  issues: ValidationIssue[],
  path: string,
  componentId: string,
  fieldKey: string,
): ValidationIssue[] {
  const pointer = componentPointer(componentId, fieldKey);
  return issues.filter(
    (issue) =>
      issue.path === path &&
      (issue.pointer === pointer || (issue.pointer?.startsWith(`${pointer}/`) ?? false)),
  );
}

/** Issues that belong to the item identity (icon, display name, missing icon, syntax). */
export function issuesForIdentity(issues: ValidationIssue[], path: string): ValidationIssue[] {
  return issues.filter(
    (issue) => issue.path === path && (!issue.component || isIdentityComponent(issue.component)),
  );
}

export function readComponentFieldValue(
  spec: BedrockComponentSpec,
  rawValue: unknown,
  field: ComponentFieldSpec,
): unknown {
  if (spec.valueMode === "primitive" || field.key === "$value") return rawValue;
  if (rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)) {
    return (rawValue as Record<string, unknown>)[field.key];
  }
  return undefined;
}

export function writeComponentFieldValue(
  spec: BedrockComponentSpec,
  rawValue: unknown,
  field: ComponentFieldSpec,
  nextFieldValue: unknown,
): unknown {
  if (spec.valueMode === "primitive" || field.key === "$value") return nextFieldValue;
  const base =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? { ...(rawValue as Record<string, unknown>) }
      : { ...(spec.defaultValue as Record<string, unknown>) };
  base[field.key] = nextFieldValue;
  return base;
}

export function formatFieldValue(field: ComponentFieldSpec, value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (field.type === "boolean") return value === true ? "开启" : value === false ? "关闭" : String(value);
  if (field.type === "enum") {
    const option = field.options?.find((item) => item.value === value);
    return option?.label ?? String(value);
  }
  if (typeof value === "number") return field.unit ? `${value} ${field.unit}` : String(value);
  return String(value);
}

/** One-line summary shown in the component list and picker. */
export function summarizeComponentValue(spec: BedrockComponentSpec, value: unknown): string {
  if (spec.valueMode === "primitive") {
    const field = spec.fields[0];
    return field ? formatFieldValue(field, value) : String(value);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return "格式异常";
  const record = value as Record<string, unknown>;
  const parts = spec.fields
    .map((field) => {
      const fieldValue = record[field.key];
      return fieldValue === undefined ? null : `${field.label} ${formatFieldValue(field, fieldValue)}`;
    })
    .filter((part): part is string => part !== null);
  return parts.length ? parts.join(" · ") : "未配置字段";
}

/** Human readable range hint shared with the validator field specs. */
export function fieldRangeHint(field: ComponentFieldSpec): string | undefined {
  const { min, max, unit, type } = field;
  if (type !== "integer" && type !== "number") return undefined;
  if (min === undefined && max === undefined) return undefined;
  const range =
    min !== undefined && max !== undefined
      ? `${min}–${max}`
      : min !== undefined
        ? `≥ ${min}`
        : `≤ ${max}`;
  return `范围 ${range}${unit ? ` ${unit}` : ""}`;
}

export const MENU_CATEGORY_OPTIONS: Array<{ value: ItemMenuCategory; label: string }> = [
  { value: "equipment", label: "装备（武器 / 护甲 / 工具）" },
  { value: "items", label: "物品（杂项 / 消耗品）" },
  { value: "nature", label: "自然（食物 / 植物 / 矿物）" },
  { value: "construction", label: "建筑（建材）" },
  { value: "none", label: "不在创造栏显示" },
];

export const MENU_CATEGORY_LABELS: Record<ItemMenuCategory, string> = {
  equipment: "装备",
  items: "物品",
  nature: "自然",
  construction: "建筑",
  none: "不在创造栏显示",
};

const CATEGORY_ORDER: ComponentCategory[] = [
  "basic",
  "combat",
  "food",
  "equipment",
  "visual",
  "behavior",
];

export interface ComponentGroup {
  id: string;
  label: string;
  ids: string[];
}

/** Groups attached component ids by catalog category, keeping catalog order. */
export function groupAttachedComponents(ids: string[]): ComponentGroup[] {
  const groups = new Map<string, ComponentGroup>();
  for (const id of ids) {
    const spec = getItemComponentSpec(id);
    const key: string = spec ? spec.category : "unknown";
    let group = groups.get(key);
    if (!group) {
      group = {
        id: key,
        label: spec ? COMPONENT_CATEGORY_LABELS[spec.category] : "其他 / 未识别",
        ids: [],
      };
      groups.set(key, group);
    }
    group.ids.push(id);
  }
  const ordered = CATEGORY_ORDER.flatMap((category) => {
    const group = groups.get(category);
    return group ? [group] : [];
  });
  const unknown = groups.get("unknown");
  return unknown ? [...ordered, unknown] : ordered;
}

export const RARITY_LABELS: Record<string, string> = {
  common: "普通",
  uncommon: "罕见",
  rare: "稀有",
  epic: "史诗",
};

/** Minecraft tooltip name colors per rarity. */
export const RARITY_TEXT_COLORS: Record<string, string> = {
  common: "#ffffff",
  uncommon: "#ffff55",
  rare: "#55ffff",
  epic: "#ff55ff",
};

/** Soft accent tint used for the preview backdrop. */
export const RARITY_TINTS: Record<string, string> = {
  common: "#8498af",
  uncommon: "#fbc253",
  rare: "#50bde3",
  epic: "#bc98ff",
};

export function rarityOf(components: Record<string, unknown>): string {
  const value = components["minecraft:rarity"];
  return typeof value === "string" && value in RARITY_LABELS ? value : "common";
}

export interface ItemStat {
  label: string;
  value: string;
  /** Line rendered inside the Minecraft-style tooltip preview. */
  tooltip: string;
  tone: "combat" | "normal";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Derives the preview stat grid + tooltip lines from known item components. */
export function buildItemStats(components: Record<string, unknown>): ItemStat[] {
  const stats: ItemStat[] = [];

  const damage = asNumber(components["minecraft:damage"]);
  if (damage !== undefined) {
    stats.push({
      label: "攻击伤害",
      value: `+${damage}`,
      tooltip: `+${damage} 攻击伤害`,
      tone: "combat",
    });
  }
  const maxDurability = asNumber(asRecord(components["minecraft:durability"])?.max_durability);
  if (maxDurability !== undefined) {
    stats.push({
      label: "最大耐久",
      value: String(maxDurability),
      tooltip: `耐久 ${maxDurability}`,
      tone: "normal",
    });
  }
  const stack = asNumber(components["minecraft:max_stack_size"]);
  if (stack !== undefined) {
    stats.push({
      label: "最大堆叠",
      value: String(stack),
      tooltip: `最大堆叠 ${stack}`,
      tone: "normal",
    });
  }
  const nutrition = asNumber(asRecord(components["minecraft:food"])?.nutrition);
  if (nutrition !== undefined) {
    stats.push({
      label: "饥饿回复",
      value: String(nutrition),
      tooltip: `回复饥饿值 ${nutrition}`,
      tone: "normal",
    });
  }
  const protection = asNumber(asRecord(components["minecraft:wearable"])?.protection);
  if (protection !== undefined) {
    stats.push({
      label: "护甲值",
      value: `+${protection}`,
      tooltip: `护甲值 +${protection}`,
      tone: "normal",
    });
  }
  const enchantability = asNumber(asRecord(components["minecraft:enchantable"])?.value);
  if (enchantability !== undefined) {
    stats.push({
      label: "附魔亲和",
      value: String(enchantability),
      tooltip: `附魔亲和度 ${enchantability}`,
      tone: "normal",
    });
  }
  const cooldown = asNumber(asRecord(components["minecraft:cooldown"])?.duration);
  if (cooldown !== undefined) {
    stats.push({
      label: "冷却时间",
      value: `${cooldown}s`,
      tooltip: `冷却时间 ${cooldown} 秒`,
      tone: "normal",
    });
  }
  const fuel = asNumber(asRecord(components["minecraft:fuel"])?.duration);
  if (fuel !== undefined) {
    stats.push({
      label: "燃烧时长",
      value: `${fuel}s`,
      tooltip: `燃烧时长 ${fuel} 秒`,
      tone: "normal",
    });
  }
  const useDuration = asNumber(asRecord(components["minecraft:use_modifiers"])?.use_duration);
  if (useDuration !== undefined) {
    stats.push({
      label: "使用耗时",
      value: `${useDuration}s`,
      tooltip: `使用耗时 ${useDuration} 秒`,
      tone: "normal",
    });
  }
  const rarity = components["minecraft:rarity"];
  if (typeof rarity === "string" && RARITY_LABELS[rarity]) {
    stats.push({
      label: "稀有度",
      value: RARITY_LABELS[rarity] ?? rarity,
      tooltip: `稀有度：${RARITY_LABELS[rarity] ?? rarity}`,
      tone: "normal",
    });
  }
  return stats;
}

/** Enabled boolean traits rendered as chips / tooltip footer. */
export function buildTraitChips(components: Record<string, unknown>): string[] {
  const chips: string[] = [];
  if (components["minecraft:hand_equipped"] === true) chips.push("武器手持姿态");
  if (components["minecraft:glint"] === true) chips.push("附魔流光");
  if (components["minecraft:allow_off_hand"] === true) chips.push("可放入副手");
  if (components["minecraft:can_destroy_in_creative"] === true) chips.push("创造模式可破坏方块");
  if (components["minecraft:should_despawn"] === true) chips.push("掉落物自动消失");
  const food = asRecord(components["minecraft:food"]);
  if (food?.can_always_eat === true) chips.push("满饥饿度可食用");
  return chips;
}
