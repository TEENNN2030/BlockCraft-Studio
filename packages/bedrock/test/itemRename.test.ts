import { describe, expect, it } from "vitest";
import {
  VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
  renameItemIdentifier,
  updateItemMeta,
  validateProject,
} from "../src/index.js";

function createProject() {
  const vfs = createEmptyAddonProject({
    name: "Rename Pack",
    description: "rename tests",
    namespace: "myteam",
  });
  addItemToVfs(vfs, {
    namespace: "myteam",
    id: "ruby_sword",
    displayNameZh: "红宝石剑",
    displayNameEn: "Ruby Sword",
    category: "equipment",
    maxStackSize: 1,
    damage: 10,
    durability: 1200,
    handEquipped: true,
  });
  vfs.writeJson("BP/recipes/ruby_sword.json", {
    format_version: "1.21.50",
    "minecraft:recipe_shaped": {
      description: { identifier: "myteam:ruby_sword" },
      tags: ["crafting_table"],
      pattern: ["A", "B"],
      key: { A: { item: "minecraft:diamond" }, B: { item: "myteam:ruby_sword" } },
      result: { item: "myteam:ruby_sword", count: 1 },
    },
  });
  vfs.writeJson("BP/recipes/other.json", {
    format_version: "1.21.50",
    "minecraft:recipe_shapeless": {
      description: { identifier: "myteam:other" },
      tags: ["crafting_table"],
      ingredients: [{ item: "myteam:ruby_sword" }],
      result: { item: "minecraft:apple" },
    },
  });
  vfs.writeJson("BP/recipes/smelt.json", {
    format_version: "1.21.50",
    "minecraft:recipe_furnace": {
      description: { identifier: "myteam:smelt" },
      tags: ["furnace"],
      input: "myteam:ruby_sword",
      output: "myteam:ruby_sword",
    },
  });
  return vfs;
}

interface RawItem {
  "minecraft:item": {
    description: { identifier: string };
    components: Record<string, { value?: string }>;
  };
}

describe("renameItemIdentifier", () => {
  it("renames file, identifier, display name key, lang entries and recipe references", () => {
    const vfs = createProject();
    const result = renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "flame_blade");
    expect(result).toEqual({
      path: "BP/items/flame_blade.json",
      identifier: "myteam:flame_blade",
      updatedRecipes: 3,
    });
    expect(vfs.has("BP/items/ruby_sword.json")).toBe(false);
    expect(vfs.has("BP/items/flame_blade.json")).toBe(true);

    const item = vfs.readJson<RawItem>("BP/items/flame_blade.json");
    expect(item["minecraft:item"].description.identifier).toBe("myteam:flame_blade");
    expect(item["minecraft:item"].components["minecraft:display_name"]?.value).toBe(
      "item.myteam:flame_blade.name",
    );
    expect(vfs.readText("RP/texts/zh_CN.lang")).toContain("item.myteam:flame_blade.name=红宝石剑");
    expect(vfs.readText("RP/texts/zh_CN.lang")).not.toContain("item.myteam:ruby_sword.name");
    expect(vfs.readText("RP/texts/en_US.lang")).toContain(
      "item.myteam:flame_blade.name=Ruby Sword",
    );

    interface ShapedRecipe {
      result: { item: string };
      key: Record<string, { item: string }>;
      description: { identifier: string };
    }
    interface ShapelessRecipe {
      ingredients: Array<{ item: string }>;
    }
    interface FurnaceRecipe {
      input: string;
      output: string;
    }
    const shaped = vfs.readJson<{ "minecraft:recipe_shaped": ShapedRecipe }>(
      "BP/recipes/ruby_sword.json",
    )["minecraft:recipe_shaped"];
    expect(shaped.result.item).toBe("myteam:flame_blade");
    expect(shaped.key.B.item).toBe("myteam:flame_blade");
    expect(shaped.description.identifier).toBe("myteam:ruby_sword");

    const shapeless = vfs.readJson<{ "minecraft:recipe_shapeless": ShapelessRecipe }>(
      "BP/recipes/other.json",
    )["minecraft:recipe_shapeless"];
    expect(shapeless.ingredients[0].item).toBe("myteam:flame_blade");

    const furnace = vfs.readJson<{ "minecraft:recipe_furnace": FurnaceRecipe }>(
      "BP/recipes/smelt.json",
    )["minecraft:recipe_furnace"];
    expect(furnace.input).toBe("myteam:flame_blade");
    expect(furnace.output).toBe("myteam:flame_blade");

    const validation = validateProject(vfs);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);
  });

  it("changes only the namespace when the short id stays the same", () => {
    const vfs = createProject();
    const result = renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "newteam", "ruby_sword");
    expect(result.path).toBe("BP/items/ruby_sword.json");
    expect(result.identifier).toBe("newteam:ruby_sword");
    expect(vfs.readText("RP/texts/zh_CN.lang")).toContain("item.newteam:ruby_sword.name=红宝石剑");
    const validation = validateProject(vfs);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);
  });

  it("returns early when the identifier is unchanged", () => {
    const vfs = createProject();
    const before = vfs.readText("BP/items/ruby_sword.json");
    const result = renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "ruby_sword");
    expect(result).toEqual({
      path: "BP/items/ruby_sword.json",
      identifier: "myteam:ruby_sword",
      updatedRecipes: 0,
    });
    expect(vfs.readText("BP/items/ruby_sword.json")).toBe(before);
  });

  it("rejects invalid namespaces, ids, duplicate files and duplicate identifiers", () => {
    const vfs = createProject();
    expect(() =>
      renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "My Team", "blade"),
    ).toThrow(/命名空间格式错误/);
    expect(() =>
      renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "Blade!"),
    ).toThrow(/物品 ID 格式错误/);
    expect(() =>
      renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "1blade"),
    ).toThrow(/物品 ID 格式错误/);

    addItemToVfs(vfs, {
      namespace: "myteam",
      id: "ruby_gem",
      displayNameZh: "红宝石",
      category: "items",
    });
    expect(() =>
      renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "ruby_gem"),
    ).toThrow(/已存在物品文件/);

    vfs.writeJson("BP/items/occupier.json", {
      format_version: "1.21.50",
      "minecraft:item": {
        description: { identifier: "myteam:flame_blade", menu_category: { category: "items" } },
        components: {
          "minecraft:icon": "myteam_ruby_gem",
          "minecraft:display_name": { value: "item.myteam:flame_blade.name" },
        },
      },
    });
    expect(() =>
      renameItemIdentifier(vfs, "BP/items/ruby_sword.json", "myteam", "flame_blade"),
    ).toThrow(/已被 BP\/items\/occupier\.json 使用/);

    expect(() => renameItemIdentifier(vfs, "RP/manifest.json", "myteam", "blade")).toThrow(
      /只能修改物品文件/,
    );
  });
});

describe("updateItemMeta", () => {
  it("adds a display_name component when the item does not have one", () => {
    const vfs = createEmptyAddonProject({
      name: "Meta Pack",
      description: "meta tests",
      namespace: "myteam",
    });
    addItemToVfs(vfs, {
      namespace: "myteam",
      id: "plain_item",
      displayNameZh: "普通物品",
      category: "items",
    });
    const path = "BP/items/plain_item.json";
    const raw = vfs.readJson<RawItem>(path);
    Reflect.deleteProperty(raw["minecraft:item"].components, "minecraft:display_name");
    vfs.writeJson(path, raw);

    updateItemMeta(vfs, path, { displayNameZh: "新名字" });
    const updated = vfs.readJson<RawItem>(path);
    expect(updated["minecraft:item"].components["minecraft:display_name"]).toEqual({
      value: "item.myteam:plain_item.name",
    });
    expect(vfs.readText("RP/texts/zh_CN.lang")).toContain("item.myteam:plain_item.name=新名字");
    expect(validateProject(vfs).valid).toBe(true);
  });
});

describe("MISSING_LANG_KEY validation", () => {
  it("warns when display_name references a missing language key", () => {
    const vfs = createProject();
    const path = "BP/items/ruby_sword.json";
    const raw = vfs.readJson<RawItem>(path);
    raw["minecraft:item"].components["minecraft:display_name"] = {
      value: "item.myteam:ghost.name",
    };
    vfs.writeJson(path, raw);

    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    const warning = result.issues.find((item) => item.code === "MISSING_LANG_KEY");
    expect(warning?.severity).toBe("warning");
    expect(warning?.pointer).toBe("/minecraft:item/components/minecraft:display_name/value");
    expect(warning?.message).toContain("item.myteam:ghost.name");

    raw["minecraft:item"].components["minecraft:display_name"] = {
      value: "直接显示的文本",
    };
    vfs.writeJson(path, raw);
    expect(validateProject(vfs).issues.some((item) => item.code === "MISSING_LANG_KEY")).toBe(
      false,
    );
  });
});
