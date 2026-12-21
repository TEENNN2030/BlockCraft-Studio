import { describe, expect, it } from "vitest";
import {
  type ValidationResult,
  type VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
  validateProject,
} from "../src/index.js";

interface ItemJson {
  format_version: string;
  "minecraft:item": {
    description: { identifier: string; menu_category?: { category: string } };
    components: Record<string, unknown>;
  };
}

function createProject() {
  const vfs = createEmptyAddonProject({
    name: "Validator Pack",
    description: "validator tests",
    namespace: "myteam",
  });
  addItemToVfs(vfs, {
    namespace: "myteam",
    id: "ruby_sword",
    displayNameZh: "红宝石剑",
    category: "equipment",
    maxStackSize: 1,
    damage: 10,
    durability: 1200,
    handEquipped: true,
  });
  return vfs;
}

function addMaterial(vfs: VirtualFileSystem, id = "ruby_gem") {
  addItemToVfs(vfs, {
    namespace: "myteam",
    id,
    displayNameZh: "红宝石",
    category: "items",
    maxStackSize: 64,
  });
  return `BP/items/${id}.json`;
}

function patchComponents(
  vfs: VirtualFileSystem,
  patch: (components: Record<string, unknown>) => void,
  path = "BP/items/ruby_sword.json",
) {
  const json = vfs.readJson<ItemJson>(path);
  patch(json["minecraft:item"].components);
  vfs.writeJson(path, json);
}

function errors(result: ValidationResult) {
  return result.issues.filter((item) => item.severity === "error");
}

function byCode(result: ValidationResult, code: string) {
  return result.issues.filter((item) => item.code === code);
}

function writeRecipe(vfs: VirtualFileSystem, name: string, doc: unknown) {
  vfs.writeJson(`BP/recipes/${name}.json`, doc);
}

describe("item component validation", () => {
  it("accepts a valid item and valid boundary stack sizes", () => {
    const vfs = createProject();
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual({ error: 0, warning: 0, info: 0 });

    const materialPath = addMaterial(vfs);
    expect(validateProject(vfs).valid).toBe(true);

    patchComponents(
      vfs,
      (c) => {
        c["minecraft:max_stack_size"] = 1;
      },
      materialPath,
    );
    expect(validateProject(vfs).valid).toBe(true);

    patchComponents(
      vfs,
      (c) => {
        c["minecraft:max_stack_size"] = 64;
      },
      materialPath,
    );
    const boundary = validateProject(vfs);
    expect(boundary.valid).toBe(true);
    expect(boundary.issues).toEqual([]);
  });

  it("rejects max_stack_size 777 with precise issue metadata", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:max_stack_size"] = 777;
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    expect(result.counts.error).toBe(1);
    const [issue] = byCode(result, "COMPONENT_RANGE");
    expect(issue).toMatchObject({
      severity: "error",
      title: "数值超出允许范围",
      path: "BP/items/ruby_sword.json",
      pointer: "/minecraft:item/components/minecraft:max_stack_size",
      component: "minecraft:max_stack_size",
      resource: "myteam:ruby_sword",
    });
    expect(issue?.message).toContain("777");
    expect(issue?.message).toContain("1–64");
    expect(issue?.suggestion).toContain("1–64");
  });

  it("enforces max_stack_size type and range boundaries", () => {
    const vfs = createProject();
    const path = addMaterial(vfs);
    for (const invalid of [0, -1, 65, 777]) {
      patchComponents(
        vfs,
        (c) => {
          c["minecraft:max_stack_size"] = invalid;
        },
        path,
      );
      const result = validateProject(vfs);
      expect(result.valid).toBe(false);
      expect(byCode(result, "COMPONENT_RANGE")).toHaveLength(1);
    }
    for (const invalid of ["64", 12.5, null, true]) {
      patchComponents(
        vfs,
        (c) => {
          c["minecraft:max_stack_size"] = invalid;
        },
        path,
      );
      const result = validateProject(vfs);
      expect(result.valid).toBe(false);
      expect(byCode(result, "COMPONENT_TYPE")).toHaveLength(1);
    }
  });

  it("rejects a string damage value", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:damage"] = "abc";
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    const [issue] = byCode(result, "COMPONENT_TYPE");
    expect(issue).toMatchObject({
      severity: "error",
      title: "字段类型错误",
      pointer: "/minecraft:item/components/minecraft:damage",
      component: "minecraft:damage",
    });
    expect(issue?.message).toContain("整数");
    expect(issue?.message).toContain("字符串");
    expect(issue?.message).toContain('"abc"');
  });

  it("enforces damage range and integer type", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:damage"] = -1;
    });
    expect(byCode(validateProject(vfs), "COMPONENT_RANGE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:damage"] = 32768;
    });
    expect(byCode(validateProject(vfs), "COMPONENT_RANGE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:damage"] = 1.5;
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:damage"] = 32767;
    });
    expect(validateProject(vfs).valid).toBe(true);
  });

  it("rejects negative durability and validates durability structure", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = { max_durability: -5 };
    });
    const negative = validateProject(vfs);
    expect(negative.valid).toBe(false);
    const [range] = byCode(negative, "COMPONENT_RANGE");
    expect(range?.pointer).toBe("/minecraft:item/components/minecraft:durability/max_durability");
    expect(range?.message).toContain("-5");

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = { max_durability: 0 };
    });
    expect(byCode(validateProject(vfs), "COMPONENT_RANGE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = { max_durability: "500" };
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = {};
    });
    const missing = byCode(validateProject(vfs), "COMPONENT_REQUIRED");
    expect(missing).toHaveLength(1);
    expect(missing[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:durability/max_durability",
    );

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = [];
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = "500";
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:durability"] = { max_durability: 100000 };
    });
    expect(validateProject(vfs).valid).toBe(true);
  });

  it("rejects missing required fields in object components", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:display_name"] = {};
    });
    const displayName = byCode(validateProject(vfs), "COMPONENT_REQUIRED");
    expect(displayName).toHaveLength(1);
    expect(displayName[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:display_name/value",
    );

    patchComponents(vfs, (c) => {
      c["minecraft:food"] = { saturation_modifier: 0.6 };
    });
    const food = byCode(validateProject(vfs), "COMPONENT_REQUIRED");
    expect(food.some((item) => item.component === "minecraft:food")).toBe(true);

    patchComponents(vfs, (c) => {
      c["minecraft:cooldown"] = { category: "custom_skill" };
    });
    expect(
      byCode(validateProject(vfs), "COMPONENT_REQUIRED").some(
        (item) => item.component === "minecraft:cooldown",
      ),
    ).toBe(true);

    patchComponents(vfs, (c) => {
      c["minecraft:fuel"] = {};
    });
    expect(
      byCode(validateProject(vfs), "COMPONENT_REQUIRED").some(
        (item) => item.component === "minecraft:fuel",
      ),
    ).toBe(true);
  });

  it("rejects invalid enum values and accepts allowed ones", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:rarity"] = "legendary";
    });
    const rarity = byCode(validateProject(vfs), "COMPONENT_ENUM");
    expect(rarity).toHaveLength(1);
    expect(rarity[0]?.pointer).toBe("/minecraft:item/components/minecraft:rarity");
    expect(rarity[0]?.suggestion).toContain("common");

    patchComponents(vfs, (c) => {
      c["minecraft:rarity"] = "epic";
    });
    expect(validateProject(vfs).valid).toBe(true);

    patchComponents(vfs, (c) => {
      c["minecraft:use_animation"] = "dance";
    });
    expect(byCode(validateProject(vfs), "COMPONENT_ENUM")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:use_animation"] = "eat";
      c["minecraft:wearable"] = { slot: "slot.armor.tail", protection: 4 };
    });
    const wearable = byCode(validateProject(vfs), "COMPONENT_ENUM");
    expect(wearable).toHaveLength(1);
    expect(wearable[0]?.pointer).toBe("/minecraft:item/components/minecraft:wearable/slot");
  });

  it("rejects wrong types for booleans, arrays and objects", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:hand_equipped"] = "true";
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:hand_equipped",
    );

    patchComponents(vfs, (c) => {
      c["minecraft:hand_equipped"] = true;
      c["minecraft:glint"] = 1;
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:glint"] = true;
      c["minecraft:food"] = ["nutrition"];
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:food"] = { nutrition: 6, can_always_eat: "false" };
    });
    const booleanField = byCode(validateProject(vfs), "COMPONENT_TYPE");
    expect(booleanField[0]?.pointer).toBe("/minecraft:item/components/minecraft:food/can_always_eat");

    patchComponents(vfs, (c) => {
      c["minecraft:food"] = { nutrition: 6, saturation_modifier: "0.6" };
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:food/saturation_modifier",
    );
  });

  it("uses per-component numeric ranges from the catalog", () => {
    const vfs = createProject();
    const cases: Array<[string, Record<string, unknown>, number]> = [
      ["minecraft:food", { nutrition: 21 }, 1],
      ["minecraft:food", { nutrition: -1 }, 1],
      ["minecraft:food", { nutrition: 6, saturation_modifier: 5.5 }, 1],
      ["minecraft:use_modifiers", { use_duration: 61 }, 1],
      ["minecraft:use_modifiers", { movement_modifier: 1.5 }, 1],
      ["minecraft:cooldown", { category: "skill", duration: 0.05 }, 1],
      ["minecraft:wearable", { slot: "slot.armor.head", protection: 31 }, 1],
      ["minecraft:enchantable", { slot: "sword", value: 0 }, 1],
      ["minecraft:fuel", { duration: 0.01 }, 1],
    ];
    for (const [componentId, value, expected] of cases) {
      patchComponents(vfs, (c) => {
      c[componentId] = value;
    });
      const rangeErrors = byCode(validateProject(vfs), "COMPONENT_RANGE").filter(
        (item) => item.component === componentId,
      );
      expect(rangeErrors, `${componentId} ${JSON.stringify(value)}`).toHaveLength(expected);
    }
    patchComponents(vfs, (c) => {
      c["minecraft:food"] = { nutrition: 20, saturation_modifier: 5 };
    });
    patchComponents(vfs, (c) => {
      c["minecraft:use_modifiers"] = { use_duration: 60, movement_modifier: 1 };
    });
    patchComponents(vfs, (c) => {
      c["minecraft:cooldown"] = { category: "skill", duration: 3600 };
    });
    patchComponents(vfs, (c) => {
      c["minecraft:wearable"] = { slot: "slot.armor.head", protection: 30 };
    });
    patchComponents(vfs, (c) => {
      c["minecraft:enchantable"] = { slot: "sword", value: 100 };
    });
    patchComponents(vfs, (c) => {
      c["minecraft:fuel"] = { duration: 10000 };
    });
    expect(validateProject(vfs).valid).toBe(true);
  });

  it("validates both icon component shapes", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:icon"] = "";
    });
    expect(byCode(validateProject(vfs), "COMPONENT_EMPTY")[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:icon",
    );

    patchComponents(vfs, (c) => {
      c["minecraft:icon"] = 123;
    });
    expect(byCode(validateProject(vfs), "COMPONENT_TYPE")).toHaveLength(1);

    patchComponents(vfs, (c) => {
      c["minecraft:icon"] = { textures: { default: "myteam_ruby_sword" } };
    });
    const objectForm = validateProject(vfs);
    expect(objectForm.valid).toBe(true);
    expect(objectForm.issues).toEqual([]);

    patchComponents(vfs, (c) => {
      c["minecraft:icon"] = { textures: {} };
    });
    const missingDefault = byCode(validateProject(vfs), "COMPONENT_REQUIRED");
    expect(missingDefault[0]?.pointer).toBe(
      "/minecraft:item/components/minecraft:icon/textures/default",
    );
  });

  it("rejects block and entity components placed on an item", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:destructible_by_mining"] = { seconds_to_destroy: 1 };
      c["minecraft:behavior.random_stroll"] = { priority: 1 };
    });
    const wrong = byCode(validateProject(vfs), "COMPONENT_WRONG_RESOURCE");
    expect(wrong).toHaveLength(2);
    expect(wrong.every((item) => item.severity === "error")).toBe(true);
    expect(wrong.map((item) => item.component)).toEqual([
      "minecraft:destructible_by_mining",
      "minecraft:behavior.random_stroll",
    ]);
  });

  it("reports unknown components as info or warning without blocking export", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:future_component"] = { anything: true };
    });
    const info = validateProject(vfs);
    expect(info.valid).toBe(true);
    expect(info.counts).toEqual({ error: 0, warning: 0, info: 1 });
    expect(byCode(info, "UNKNOWN_COMPONENT")[0]?.severity).toBe("info");

    patchComponents(vfs, (c) => {
      c["custom:thing"] = 1;
    });
    const warning = validateProject(vfs);
    expect(warning.valid).toBe(true);
    expect(byCode(warning, "COMPONENT_UNKNOWN_NAMESPACE")[0]?.severity).toBe("warning");
  });

  it("warns about suspicious component combinations", () => {
    const vfs = createProject();
    const path = addMaterial(vfs);
    patchComponents(
      vfs,
      (c) => {
        c["minecraft:durability"] = { max_durability: 100 };
      },
      path,
    );
    const stackDurability = validateProject(vfs);
    expect(stackDurability.valid).toBe(true);
    expect(stackDurability.counts.error).toBe(0);
    const [warning] = byCode(stackDurability, "COMPONENT_STACK_DURABILITY");
    expect(warning?.severity).toBe("warning");
    expect(warning?.pointer).toBe("/minecraft:item/components/minecraft:max_stack_size");

    patchComponents(
      vfs,
      (c) => {
        c["minecraft:wearable"] = { slot: "slot.armor.chest", protection: 5 };
      },
      path,
    );
    expect(byCode(validateProject(vfs), "COMPONENT_STACK_WEARABLE")[0]?.severity).toBe("warning");

    patchComponents(vfs, (c) => {
      Reflect.deleteProperty(c, "minecraft:icon");
    });
    const missingIcon = validateProject(vfs);
    expect(missingIcon.valid).toBe(true);
    expect(byCode(missingIcon, "MISSING_ICON_COMPONENT")[0]?.severity).toBe("warning");
  });

  it("counts errors, warnings and info separately", () => {
    const vfs = createProject();
    patchComponents(vfs, (c) => {
      c["minecraft:max_stack_size"] = 777;
      c["custom:thing"] = 1;
      c["minecraft:future_component"] = {};
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    expect(result.counts).toEqual({ error: 1, warning: 1, info: 1 });
  });
});

describe("recipe validation", () => {
  it("accepts valid shaped, shapeless and furnace recipes", () => {
    const vfs = createProject();
    writeRecipe(vfs, "ruby_sword", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ruby_sword" },
        tags: ["crafting_table"],
        pattern: ["A", "B"],
        key: { A: { item: "minecraft:diamond" }, B: { item: "minecraft:stick" } },
        result: { item: "myteam:ruby_sword", count: 2 },
      },
    });
    writeRecipe(vfs, "gold_ingot", {
      format_version: "1.21.50",
      "minecraft:recipe_shapeless": {
        description: { identifier: "myteam:gold_ingot" },
        tags: ["crafting_table"],
        ingredients: [{ item: "myteam:ruby_sword" }, { item: "minecraft:apple" }],
        result: { item: "minecraft:gold_ingot", count: 1 },
      },
    });
    writeRecipe(vfs, "glass", {
      format_version: "1.21.50",
      "minecraft:recipe_furnace": {
        description: { identifier: "myteam:glass" },
        tags: ["furnace", "smoker"],
        input: "minecraft:sand",
        output: "minecraft:glass",
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects malformed shaped recipes", () => {
    const vfs = createProject();
    writeRecipe(vfs, "bad", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "Bad ID" },
        tags: [],
        pattern: ["A"],
        key: { B: { item: "minecraft:diamond" } },
        result: { item: "myteam:ruby_sword", count: 0 },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    expect(byCode(result, "RECIPE_IDENTIFIER")[0]?.pointer).toBe(
      "/minecraft:recipe_shaped/description/identifier",
    );
    expect(byCode(result, "RECIPE_TAGS")[0]?.pointer).toBe("/minecraft:recipe_shaped/tags");
    const patternKey = byCode(result, "RECIPE_PATTERN_KEY");
    expect(patternKey).toHaveLength(1);
    expect(patternKey[0]?.pointer).toBe("/minecraft:recipe_shaped/pattern/0");
    expect(patternKey[0]?.message).toContain("A");
    const count = byCode(result, "RECIPE_COUNT");
    expect(count[0]?.pointer).toBe("/minecraft:recipe_shaped/result/count");
  });

  it("rejects recipes with missing key, result or ingredients", () => {
    const vfs = createProject();
    writeRecipe(vfs, "no-key", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:no_key" },
        tags: ["crafting_table"],
        pattern: ["A"],
        result: { item: "myteam:ruby_sword" },
      },
    });
    writeRecipe(vfs, "no-result", {
      format_version: "1.21.50",
      "minecraft:recipe_shapeless": {
        description: { identifier: "myteam:no_result" },
        tags: ["crafting_table"],
        ingredients: [{ item: "minecraft:apple" }],
      },
    });
    writeRecipe(vfs, "no-ingredients", {
      format_version: "1.21.50",
      "minecraft:recipe_shapeless": {
        description: { identifier: "myteam:no_ingredients" },
        tags: ["crafting_table"],
        ingredients: [],
        result: { item: "minecraft:apple" },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    expect(byCode(result, "RECIPE_KEY")[0]?.pointer).toBe("/minecraft:recipe_shaped/key");
    expect(byCode(result, "RECIPE_RESULT")[0]?.pointer).toBe(
      "/minecraft:recipe_shapeless/result",
    );
    expect(byCode(result, "RECIPE_INGREDIENTS")[0]?.pointer).toBe(
      "/minecraft:recipe_shapeless/ingredients",
    );
  });

  it("rejects duplicate recipe identifiers and invalid item ids", () => {
    const vfs = createProject();
    const shaped = (name: string, item: string) =>
      writeRecipe(vfs, name, {
        format_version: "1.21.50",
        "minecraft:recipe_shaped": {
          description: { identifier: "myteam:same_id" },
          tags: ["crafting_table"],
          pattern: ["A"],
          key: { A: { item } },
          result: { item: "myteam:ruby_sword" },
        },
      });
    shaped("first", "minecraft:diamond");
    shaped("second", "Not A Valid Id");
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    expect(byCode(result, "RECIPE_DUPLICATE_IDENTIFIER")).toHaveLength(1);
    expect(byCode(result, "RECIPE_ITEM_ID")[0]?.pointer).toBe(
      "/minecraft:recipe_shaped/key/A/item",
    );
  });

  it("warns when a recipe references an item not defined in the project", () => {
    const vfs = createProject();
    writeRecipe(vfs, "ghost", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ghost" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:diamond" } },
        result: { item: "myteam:ghost_sword" },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    const [warning] = byCode(result, "RECIPE_ITEM_REFERENCE");
    expect(warning?.severity).toBe("warning");
    expect(warning?.pointer).toBe("/minecraft:recipe_shaped/result/item");
    expect(warning?.message).toContain("myteam:ghost_sword");
  });

  it("reports unsupported recipe types as info", () => {
    const vfs = createProject();
    writeRecipe(vfs, "smithing", {
      format_version: "1.21.50",
      "minecraft:recipe_smithing_transform": {
        description: { identifier: "myteam:smithing" },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(byCode(result, "RECIPE_UNSUPPORTED")[0]?.severity).toBe("info");
  });
});

describe("project level issues", () => {
  it("gives syntax, manifest and link issues structured metadata", () => {
    const vfs = createProject();
    vfs.writeText("BP/items/broken.json", "{ not valid json");
    const syntax = validateProject(vfs);
    expect(syntax.valid).toBe(false);
    const [syntaxIssue] = byCode(syntax, "JSON_SYNTAX");
    expect(syntaxIssue).toMatchObject({ severity: "error", title: "JSON 语法错误" });
    expect(syntaxIssue?.suggestion).toBeTruthy();

    const noManifest = createProject();
    noManifest.delete("RP/manifest.json");
    const manifest = validateProject(noManifest);
    expect(manifest.valid).toBe(false);
    expect(byCode(manifest, "MISSING_MANIFEST")[0]?.title).toBe("缺少包清单");

    const unlinked = createProject();
    const bp = unlinked.readJson<{ dependencies?: unknown[] }>("BP/manifest.json");
    bp.dependencies = [];
    unlinked.writeJson("BP/manifest.json", bp);
    const linked = validateProject(unlinked);
    expect(linked.valid).toBe(true);
    expect(byCode(linked, "BP_RP_UNLINKED")[0]?.severity).toBe("warning");
  });
});
