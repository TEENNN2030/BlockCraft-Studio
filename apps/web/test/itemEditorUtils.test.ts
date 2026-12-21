import { describe, expect, it } from "vitest";
import { type ValidationIssue, getItemComponentSpec } from "@mc-studio/bedrock";
import {
  buildItemStats,
  buildTraitChips,
  componentPointer,
  fieldRangeHint,
  formatFieldValue,
  groupAttachedComponents,
  isIdentityComponent,
  issuesForComponent,
  issuesForField,
  issuesForIdentity,
  rarityOf,
  readComponentFieldValue,
  summarizeComponentValue,
  writeComponentFieldValue,
} from "../src/components/item-editor/itemEditorUtils.js";

const ITEM_PATH = "BP/items/ruby_sword.json";

function specOf(id: string) {
  const spec = getItemComponentSpec(id);
  if (!spec) throw new Error(`缺少组件定义：${id}`);
  return spec;
}

function issue(partial: Partial<ValidationIssue>): ValidationIssue {
  return {
    severity: "error",
    code: "TEST",
    title: "测试问题",
    message: "测试消息",
    path: ITEM_PATH,
    ...partial,
  };
}

describe("componentPointer", () => {
  it("builds component and field pointers matching the validator", () => {
    expect(componentPointer("minecraft:damage")).toBe("/minecraft:item/components/minecraft:damage");
    expect(componentPointer("minecraft:durability", "max_durability")).toBe(
      "/minecraft:item/components/minecraft:durability/max_durability",
    );
  });

  it("treats the primitive $value field as the component itself", () => {
    expect(componentPointer("minecraft:damage", "$value")).toBe(
      "/minecraft:item/components/minecraft:damage",
    );
  });
});

describe("issue matching", () => {
  const issues: ValidationIssue[] = [
    issue({ pointer: "/minecraft:item/components/minecraft:damage", component: "minecraft:damage" }),
    issue({
      severity: "warning",
      pointer: "/minecraft:item/components/minecraft:durability/max_durability",
      component: "minecraft:durability",
    }),
    issue({
      severity: "warning",
      code: "MISSING_LANG_KEY",
      pointer: "/minecraft:item/components/minecraft:display_name/value",
      component: "minecraft:display_name",
    }),
    issue({ code: "MISSING_ICON_COMPONENT", component: "minecraft:icon" }),
    issue({ code: "NO_ITEM", pointer: "", component: undefined }),
    issue({ code: "OTHER_FILE", path: "BP/items/other.json", component: "minecraft:damage" }),
  ];

  it("issuesForComponent returns the component itself and its nested fields", () => {
    expect(issuesForComponent(issues, ITEM_PATH, "minecraft:damage")).toHaveLength(1);
    expect(issuesForComponent(issues, ITEM_PATH, "minecraft:durability")).toHaveLength(1);
    expect(issuesForComponent(issues, ITEM_PATH, "minecraft:max_stack_size")).toHaveLength(0);
  });

  it("issuesForField matches only the given field pointer", () => {
    expect(
      issuesForField(issues, ITEM_PATH, "minecraft:durability", "max_durability"),
    ).toHaveLength(1);
    expect(issuesForField(issues, ITEM_PATH, "minecraft:durability", "damage_chance")).toHaveLength(
      0,
    );
    expect(issuesForField(issues, ITEM_PATH, "minecraft:damage", "$value")).toHaveLength(1);
  });

  it("issuesForIdentity keeps item-level and identity component issues only", () => {
    const identity = issuesForIdentity(issues, ITEM_PATH);
    expect(identity.map((item) => item.code)).toEqual([
      "MISSING_LANG_KEY",
      "MISSING_ICON_COMPONENT",
      "NO_ITEM",
    ]);
  });
});

describe("component field read / write", () => {
  it("reads primitive components directly", () => {
    const spec = specOf("minecraft:damage");
    expect(readComponentFieldValue(spec, 10, spec.fields[0])).toBe(10);
  });

  it("reads object component fields", () => {
    const spec = specOf("minecraft:durability");
    expect(
      readComponentFieldValue(spec, { max_durability: 1200, damage_chance: 50 }, spec.fields[0]),
    ).toBe(1200);
  });

  it("writes primitive components as a bare value", () => {
    const spec = specOf("minecraft:max_stack_size");
    expect(writeComponentFieldValue(spec, 16, spec.fields[0], 64)).toBe(64);
  });

  it("merges object component fields without dropping siblings", () => {
    const spec = specOf("minecraft:durability");
    const next = writeComponentFieldValue(
      spec,
      { max_durability: 1200, damage_chance: 50 },
      spec.fields[0],
      2000,
    );
    expect(next).toEqual({ max_durability: 2000, damage_chance: 50 });
  });

  it("falls back to defaults when the stored object component is malformed", () => {
    const spec = specOf("minecraft:durability");
    const next = writeComponentFieldValue(spec, 5, spec.fields[0], 800);
    expect(next).toEqual({ ...(spec.defaultValue as Record<string, unknown>), max_durability: 800 });
    expect(next).not.toBe(spec.defaultValue);
  });
});

describe("formatting helpers", () => {
  it("formats booleans, enums, numbers with units and missing values", () => {
    const handSpec = specOf("minecraft:hand_equipped");
    const raritySpec = specOf("minecraft:rarity");
    const damageSpec = specOf("minecraft:damage");
    expect(formatFieldValue(handSpec.fields[0], true)).toBe("开启");
    expect(formatFieldValue(handSpec.fields[0], false)).toBe("关闭");
    expect(formatFieldValue(raritySpec.fields[0], "epic")).toBe("史诗（紫色）");
    expect(formatFieldValue(raritySpec.fields[0], "unknown")).toBe("unknown");
    expect(formatFieldValue(damageSpec.fields[0], 10)).toBe("10 点");
    expect(formatFieldValue(damageSpec.fields[0], undefined)).toBe("—");
  });

  it("summarizes primitive and object components for the list", () => {
    const damage = specOf("minecraft:damage");
    const durability = specOf("minecraft:durability");
    const food = specOf("minecraft:food");
    expect(summarizeComponentValue(damage, 10)).toBe("10 点");
    expect(summarizeComponentValue(durability, { max_durability: 1200 })).toBe(
      "最大耐久值 1200 点",
    );
    expect(
      summarizeComponentValue(food, { nutrition: 4, saturation_modifier: 0.6 }),
    ).toBe("回复饥饿值 4 点 · 饱和度倍率 0.6");
    expect(summarizeComponentValue(food, {})).toBe("未配置字段");
    expect(summarizeComponentValue(food, "broken")).toBe("格式异常");
  });

  it("builds human readable range hints from field bounds", () => {
    expect(fieldRangeHint(specOf("minecraft:max_stack_size").fields[0])).toBe("范围 1–64 个");
    expect(fieldRangeHint(specOf("minecraft:damage").fields[0])).toBe("范围 0–32767 点");
    expect(fieldRangeHint(specOf("minecraft:cooldown").fields[0])).toBeUndefined();
    expect(fieldRangeHint(specOf("minecraft:hand_equipped").fields[0])).toBeUndefined();
  });
});

describe("component grouping", () => {
  it("recognizes identity components", () => {
    expect(isIdentityComponent("minecraft:icon")).toBe(true);
    expect(isIdentityComponent("minecraft:display_name")).toBe(true);
    expect(isIdentityComponent("minecraft:damage")).toBe(false);
  });

  it("groups components by catalog category in a stable order", () => {
    const groups = groupAttachedComponents([
      "minecraft:fuel",
      "minecraft:hand_equipped",
      "minecraft:damage",
      "minecraft:max_stack_size",
      "minecraft:durability",
      "minecraft:custom_unknown",
    ]);
    expect(groups.map((group) => group.id)).toEqual([
      "basic",
      "combat",
      "equipment",
      "visual",
      "behavior",
      "unknown",
    ]);
    expect(groups[0].ids).toEqual(["minecraft:max_stack_size"]);
    expect(groups[5].label).toBe("其他 / 未识别");
  });

  it("omits empty groups", () => {
    expect(groupAttachedComponents(["minecraft:damage"]).map((group) => group.id)).toEqual([
      "combat",
    ]);
    expect(groupAttachedComponents([])).toEqual([]);
  });
});

describe("preview stats", () => {
  it("derives stats and tooltip lines from known components", () => {
    const stats = buildItemStats({
      "minecraft:damage": 10,
      "minecraft:durability": { max_durability: 1200 },
      "minecraft:max_stack_size": 1,
      "minecraft:wearable": { protection: 6, slot: "slot.armor.chest" },
      "minecraft:food": { nutrition: 4 },
      "minecraft:enchantable": { value: 15 },
      "minecraft:cooldown": { category: "skill", duration: 3.5 },
      "minecraft:fuel": { duration: 20 },
      "minecraft:use_modifiers": { use_duration: 1.6 },
      "minecraft:rarity": "epic",
    });
    expect(stats.map((stat) => `${stat.label}=${stat.value}`)).toEqual([
      "攻击伤害=+10",
      "最大耐久=1200",
      "最大堆叠=1",
      "饥饿回复=4",
      "护甲值=+6",
      "附魔亲和=15",
      "冷却时间=3.5s",
      "燃烧时长=20s",
      "使用耗时=1.6s",
      "稀有度=史诗",
    ]);
    expect(stats[0]).toMatchObject({ tooltip: "+10 攻击伤害", tone: "combat" });
    expect(stats[1].tone).toBe("normal");
  });

  it("ignores malformed component values", () => {
    const stats = buildItemStats({
      "minecraft:damage": "777",
      "minecraft:durability": 500,
      "minecraft:max_stack_size": "many",
      "minecraft:rarity": "legendary",
    });
    expect(stats).toEqual([]);
  });

  it("reads rarity with a common fallback and lists enabled traits", () => {
    expect(rarityOf({ "minecraft:rarity": "rare" })).toBe("rare");
    expect(rarityOf({ "minecraft:rarity": "legendary" })).toBe("common");
    expect(rarityOf({})).toBe("common");

    expect(
      buildTraitChips({
        "minecraft:hand_equipped": true,
        "minecraft:glint": true,
        "minecraft:allow_off_hand": false,
        "minecraft:can_destroy_in_creative": true,
        "minecraft:should_despawn": true,
        "minecraft:food": { can_always_eat: true },
      }),
    ).toEqual(["武器手持姿态", "附魔流光", "创造模式可破坏方块", "掉落物自动消失", "满饥饿度可食用"]);
    expect(buildTraitChips({})).toEqual([]);
  });
});
