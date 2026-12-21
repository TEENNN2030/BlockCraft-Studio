import { describe, expect, it } from "vitest";
import {
  RECIPE_MATERIAL_CATALOG,
  RECIPE_MATERIAL_CATEGORY_LABELS,
  type FurnaceRecipe,
  type Recipe,
  type ShapedRecipe,
  type ShapelessRecipe,
  VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
  emptyRecipe,
  getRecipeMaterial,
  planRecipeKindChange,
  readRecipe,
  recipeDocument,
  recipeIdentifierId,
  recipeItemId,
  shapedPattern,
  validateProject,
  writeRecipe,
} from "../src/index.js";

function shaped(overrides: Partial<ShapedRecipe> = {}): ShapedRecipe {
  return {
    kind: "shaped",
    identifier: "myteam:ruby_sword",
    slots: ["minecraft:diamond", "minecraft:stick", "", "", "minecraft:stick", "", "", "", ""],
    output: "myteam:ruby_sword",
    count: 1,
    stations: ["crafting_table"],
    ...overrides,
  };
}

function shapeless(overrides: Partial<ShapelessRecipe> = {}): ShapelessRecipe {
  return {
    kind: "shapeless",
    identifier: "myteam:fruit_bowl",
    ingredients: [{ item: "minecraft:apple" }, { item: "minecraft:bowl" }],
    output: "minecraft:apple",
    count: 1,
    stations: ["crafting_table"],
    ...overrides,
  };
}

function furnace(overrides: Partial<FurnaceRecipe> = {}): FurnaceRecipe {
  return {
    kind: "furnace",
    identifier: "myteam:glass",
    input: "minecraft:sand",
    output: "minecraft:glass",
    stations: ["furnace"],
    ...overrides,
  };
}

function project() {
  const vfs = createEmptyAddonProject({
    name: "Recipe Pack",
    description: "recipe tests",
    namespace: "myteam",
  });
  addItemToVfs(vfs, {
    namespace: "myteam",
    id: "ruby_sword",
    displayNameZh: "红宝石剑",
    displayNameEn: "Ruby Sword",
    category: "equipment",
    maxStackSize: 1,
  });
  return vfs;
}

describe("recipe material catalog", () => {
  it("contains unique, well-formed Bedrock identifiers with Chinese names and categories", () => {
    expect(RECIPE_MATERIAL_CATALOG.length).toBeGreaterThan(200);
    const ids = new Set<string>();
    for (const material of RECIPE_MATERIAL_CATALOG) {
      expect(material.id).toMatch(/^minecraft:[a-z0-9_]+$/);
      expect(material.id).not.toMatch(/^minecraft:item\./);
      expect(material.name.trim().length).toBeGreaterThan(0);
      expect(RECIPE_MATERIAL_CATEGORY_LABELS[material.category]).toBeTruthy();
      expect(ids.has(material.id)).toBe(false);
      ids.add(material.id);
    }
    for (const id of [
      "minecraft:stick",
      "minecraft:diamond",
      "minecraft:iron_ingot",
      "minecraft:oak_planks",
      "minecraft:golden_sword",
      "minecraft:apple",
      "minecraft:crafting_table",
      "minecraft:furnace",
      "minecraft:torch",
      "minecraft:redstone",
      "minecraft:netherite_ingot",
      "minecraft:glass",
      "minecraft:sand",
      "minecraft:blaze_rod",
      "minecraft:book",
      "minecraft:bread",
    ]) {
      expect(ids.has(id)).toBe(true);
    }
    expect(getRecipeMaterial("minecraft:diamond")).toEqual({
      id: "minecraft:diamond",
      name: "钻石",
      category: "gem",
    });
    expect(getRecipeMaterial("minecraft:not_real")).toBeUndefined();
  });

  it("uses accurate Bedrock identifiers rather than Java-only names", () => {
    const ids = new Set(RECIPE_MATERIAL_CATALOG.map((material) => material.id));
    expect(ids.has("minecraft:hardened_clay")).toBe(true);
    expect(ids.has("minecraft:terracotta")).toBe(false);
    expect(ids.has("minecraft:noteblock")).toBe(true);
    expect(ids.has("minecraft:note_block")).toBe(false);
    expect(ids.has("minecraft:golden_rail")).toBe(true);
    expect(ids.has("minecraft:powered_rail")).toBe(false);
    expect(ids.has("minecraft:snow")).toBe(true);
    expect(ids.has("minecraft:snow_block")).toBe(false);
    expect(ids.has("minecraft:brick_block")).toBe(true);
    expect(ids.has("minecraft:red_nether_brick")).toBe(true);
    expect(ids.has("minecraft:red_nether_bricks")).toBe(false);
  });
});

describe("recipe read/write", () => {
  it("round-trips a shaped recipe and syncs pattern/key from the grid", () => {
    const vfs = project();
    const recipe = shaped();
    const path = writeRecipe(vfs, recipe);
    expect(path).toBe("BP/recipes/ruby_sword.json");
    const doc = vfs.readJson<Record<string, unknown>>(path);
    expect(doc?.format_version).toBe("1.21.50");
    const body = doc?.["minecraft:recipe_shaped"] as Record<string, unknown>;
    expect(body.pattern).toEqual(["AB", " B"]);
    expect(body.key).toEqual({ A: { item: "minecraft:diamond" }, B: { item: "minecraft:stick" } });
    expect(body.result).toEqual({ item: "myteam:ruby_sword", count: 1 });
    expect(readRecipe(vfs.readText(path) ?? "")).toEqual(recipe);
  });

  it("compacts the pattern and keeps existing key symbols when saving unchanged recipes", () => {
    const vfs = project();
    vfs.writeJson("BP/recipes/gem.json", {
      format_version: "1.21.50",
      custom_top_level: { keep: true },
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:gem", note: "keep-description" },
        tags: ["crafting_table"],
        priority: 7,
        pattern: ["# "],
        key: { "#": { item: "minecraft:diamond" } },
        result: { item: "minecraft:stick", count: 2 },
      },
    });
    const original = vfs.readText("BP/recipes/gem.json") ?? "";
    const recipe = readRecipe(original);
    expect(recipe).toEqual(
      shaped({
        identifier: "myteam:gem",
        slots: ["minecraft:diamond", "", "", "", "", "", "", "", ""],
        output: "minecraft:stick",
        count: 2,
      }),
    );
    writeRecipe(vfs, recipe, "BP/recipes/gem.json");
    const doc = vfs.readJson<Record<string, unknown>>("BP/recipes/gem.json");
    expect(doc?.custom_top_level).toEqual({ keep: true });
    const body = doc?.["minecraft:recipe_shaped"] as Record<string, unknown>;
    expect(body.priority).toBe(7);
    expect((body.description as Record<string, unknown>).note).toBe("keep-description");
    expect(body.pattern).toEqual(["#"]);
    expect(body.key).toEqual({ "#": { item: "minecraft:diamond" } });
    expect(body.result).toEqual({ item: "minecraft:stick", count: 2 });
  });

  it("drops stale key symbols when a material is replaced or removed", () => {
    const vfs = project();
    const recipe = shaped({
      slots: [
        "minecraft:diamond",
        "minecraft:stick",
        "minecraft:diamond",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
    });
    writeRecipe(vfs, recipe);
    const replaced = shaped({
      ...recipe,
      slots: [
        "minecraft:iron_ingot",
        "minecraft:stick",
        "minecraft:iron_ingot",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
    });
    writeRecipe(vfs, replaced, "BP/recipes/ruby_sword.json");
    const doc = vfs.readJson<Record<string, unknown>>("BP/recipes/ruby_sword.json");
    const body = doc?.["minecraft:recipe_shaped"] as Record<string, unknown>;
    expect(body.pattern).toEqual(["ABA"]);
    expect(body.key).toEqual({
      A: { item: "minecraft:iron_ingot" },
      B: { item: "minecraft:stick" },
    });
    expect(readRecipe(vfs.readText("BP/recipes/ruby_sword.json") ?? "").slots).toEqual(
      replaced.slots,
    );
  });

  it("preserves shapeless ingredient order and explicit counts", () => {
    const vfs = project();
    const recipe = shapeless({
      ingredients: [
        { item: "minecraft:apple", count: 2 },
        { item: "minecraft:bowl" },
        { item: "minecraft:apple" },
      ],
      output: "myteam:fruit_bowl",
      count: 2,
    });
    const path = writeRecipe(vfs, recipe);
    const doc = vfs.readJson<Record<string, unknown>>(path);
    const body = doc?.["minecraft:recipe_shapeless"] as Record<string, unknown>;
    expect(body.ingredients).toEqual([
      { item: "minecraft:apple", count: 2 },
      { item: "minecraft:bowl" },
      { item: "minecraft:apple" },
    ]);
    expect(body.result).toEqual({ item: "myteam:fruit_bowl", count: 2 });
    expect(readRecipe(vfs.readText(path) ?? "")).toEqual(recipe);
  });

  it("keeps explicit ingredient count 1 and omits the default count in results", () => {
    const vfs = project();
    vfs.writeJson("BP/recipes/count.json", {
      format_version: "1.21.50",
      "minecraft:recipe_shapeless": {
        description: { identifier: "myteam:count" },
        tags: ["crafting_table"],
        ingredients: [{ item: "minecraft:apple", count: 1 }],
        result: { item: "minecraft:apple" },
      },
    });
    const recipe = readRecipe(vfs.readText("BP/recipes/count.json") ?? "");
    writeRecipe(vfs, recipe, "BP/recipes/count.json");
    const doc = vfs.readJson<Record<string, unknown>>("BP/recipes/count.json");
    const body = doc?.["minecraft:recipe_shapeless"] as Record<string, unknown>;
    expect(body.ingredients).toEqual([{ item: "minecraft:apple", count: 1 }]);
    expect(body.result).toEqual({ item: "minecraft:apple" });
  });

  it("writes furnace recipes without inventing an output count field", () => {
    const vfs = project();
    const recipe = furnace({ stations: ["furnace", "smoker"] });
    const path = writeRecipe(vfs, recipe);
    const doc = vfs.readJson<Record<string, unknown>>(path);
    const body = doc?.["minecraft:recipe_furnace"] as Record<string, unknown>;
    expect(body.tags).toEqual(["furnace", "smoker"]);
    expect(body.input).toBe("minecraft:sand");
    expect(body.output).toBe("minecraft:glass");
    expect("result" in body).toBe(false);
    expect("count" in body).toBe(false);
    expect(readRecipe(vfs.readText(path) ?? "")).toEqual(recipe);
  });

  it("rejects invalid identifiers, items, counts and duplicate ids", () => {
    const vfs = project();
    expect(() => writeRecipe(vfs, shaped({ identifier: "Bad ID" }))).toThrow("请填写配方 ID");
    expect(() => writeRecipe(vfs, shaped({ output: "not valid" }))).toThrow("请选择产物");
    expect(() => writeRecipe(vfs, shaped({ slots: Array(9).fill("") }))).toThrow("至少一个合成材料");
    expect(() =>
      writeRecipe(vfs, shaped({ slots: ["Bad Id", "", "", "", "", "", "", "", ""] })),
    ).toThrow("格式无效");
    expect(() => writeRecipe(vfs, shaped({ count: 0 }))).toThrow("产物数量应为 1–64");
    expect(() => writeRecipe(vfs, shaped({ count: 65 }))).toThrow("产物数量应为 1–64");
    expect(() =>
      writeRecipe(vfs, shapeless({ ingredients: [{ item: "minecraft:apple", count: 5 }, { item: "minecraft:bowl", count: 5 }] })),
    ).toThrow("总数不能超过 9");
    expect(() =>
      writeRecipe(vfs, shapeless({ ingredients: [{ item: "minecraft:apple", count: 0 }] })),
    ).toThrow("材料数量应为 1–64");
    expect(() => writeRecipe(vfs, furnace({ input: "" }))).toThrow("有效的熔炼原料");
    expect(() => writeRecipe(vfs, furnace({ stations: [] }))).toThrow("至少选择一种熔炼设备");
    expect(() => writeRecipe(vfs, furnace({ stations: [""] }))).toThrow("至少选择一种熔炼设备");
    expect(recipeIdentifierId.test("myteam:ruby_sword")).toBe(true);
    expect(recipeItemId.test("minecraft:diamond_sword")).toBe(true);

    writeRecipe(vfs, shaped());
    expect(() => writeRecipe(vfs, shaped())).toThrow("同名文件已存在");
    expect(() =>
      writeRecipe(vfs, shaped(), "BP/recipes/missing.json"),
    ).toThrow("请重新打开原配方");
    vfs.writeJson("BP/recipes/other.json", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:other" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:stick" } },
        result: { item: "minecraft:stick" },
      },
    });
    expect(() =>
      writeRecipe(vfs, shaped({ identifier: "myteam:other" }), "BP/recipes/ruby_sword.json"),
    ).toThrow("该配方 ID 已在 BP/recipes/other.json 中使用");
  });

  it("refuses complex structures instead of rewriting them", () => {
    const complex = [
      // unused key mapping
      {
        format_version: "1.21.50",
        "minecraft:recipe_shaped": {
          description: { identifier: "myteam:a" },
          tags: ["crafting_table"],
          pattern: ["A"],
          key: { A: { item: "minecraft:diamond" }, B: { item: "minecraft:stick" } },
          result: { item: "minecraft:stick" },
        },
      },
      // key alternatives array
      {
        format_version: "1.21.50",
        "minecraft:recipe_shaped": {
          description: { identifier: "myteam:b" },
          tags: ["crafting_table"],
          pattern: ["A"],
          key: { A: [{ item: "minecraft:oak_planks" }, { item: "minecraft:spruce_planks" }] },
          result: { item: "minecraft:stick" },
        },
      },
      // data value on key item
      {
        format_version: "1.21.50",
        "minecraft:recipe_shaped": {
          description: { identifier: "myteam:c" },
          tags: ["crafting_table"],
          pattern: ["A"],
          key: { A: { item: "minecraft:wool", data: 1 } },
          result: { item: "minecraft:stick" },
        },
      },
      // non-crafting station
      {
        format_version: "1.21.50",
        "minecraft:recipe_shaped": {
          description: { identifier: "myteam:d" },
          tags: ["stonecutter"],
          pattern: ["A"],
          key: { A: { item: "minecraft:diamond" } },
          result: { item: "minecraft:stick" },
        },
      },
      // shapeless over nine slots
      {
        format_version: "1.21.50",
        "minecraft:recipe_shapeless": {
          description: { identifier: "myteam:e" },
          tags: ["crafting_table"],
          ingredients: [{ item: "minecraft:apple", count: 5 }, { item: "minecraft:apple", count: 5 }],
          result: { item: "minecraft:apple" },
        },
      },
      // object furnace input
      {
        format_version: "1.21.50",
        "minecraft:recipe_furnace": {
          description: { identifier: "myteam:f" },
          tags: ["furnace"],
          input: { item: "minecraft:sand" },
          output: "minecraft:glass",
        },
      },
    ];
    for (const doc of complex) {
      expect(() => readRecipe(JSON.stringify(doc))).toThrow("请用 JSON 编辑");
    }
    expect(() => readRecipe("{ not json")).toThrow(SyntaxError);
    expect(() =>
      readRecipe(
        JSON.stringify({
          format_version: "1.21.50",
          "minecraft:recipe_shaped": {
            description: { identifier: "myteam:x" },
            tags: ["crafting_table"],
            pattern: ["A"],
            key: { A: { item: "minecraft:diamond" } },
            result: { item: "minecraft:stick" },
          },
          "minecraft:recipe_shapeless": {
            description: { identifier: "myteam:y" },
            tags: ["crafting_table"],
            ingredients: [{ item: "minecraft:apple" }],
            result: { item: "minecraft:apple" },
          },
        }),
      ),
    ).toThrow("请用 JSON 编辑");
  });

  it("requires an explicit type-change option when rewriting an existing recipe with another kind", () => {
    const vfs = project();
    const path = writeRecipe(vfs, shaped());
    const furnaceRecipe = furnace({
      identifier: "myteam:ruby_sword",
      input: "minecraft:diamond",
      output: "myteam:ruby_sword",
    });
    expect(() => writeRecipe(vfs, furnaceRecipe, path)).toThrow("请重新打开原配方");
    const original = vfs.readText(path) ?? "";
    expect(vfs.readText(path)).toBe(original);
    writeRecipe(vfs, furnaceRecipe, path, { allowTypeChange: true });
    const doc = vfs.readJson<Record<string, unknown>>(path);
    expect(Object.keys(doc ?? {}).filter((key) => key.startsWith("minecraft:recipe_"))).toEqual([
      "minecraft:recipe_furnace",
    ]);
    expect(readRecipe(vfs.readText(path) ?? "")).toEqual(furnaceRecipe);
  });

  it("keeps top-level fields and description extras when migrating between recipe types", () => {
    const vfs = project();
    vfs.writeJson("BP/recipes/migrate.json", {
      format_version: "1.21.50",
      custom_top_level: "keep",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:migrate", group: "keep-group" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:diamond" } },
        result: { item: "minecraft:stick" },
        priority: 3,
      },
    });
    const original = vfs.readText("BP/recipes/migrate.json") ?? "";
    const recipe = readRecipe(original);
    const plan = planRecipeKindChange(recipe, "furnace", original);
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.dropped.join(" ")).toContain("priority");
    writeRecipe(vfs, plan.next, "BP/recipes/migrate.json", { allowTypeChange: true });
    const doc = vfs.readJson<Record<string, unknown>>("BP/recipes/migrate.json");
    expect(doc?.custom_top_level).toBe("keep");
    expect(Object.keys(doc ?? {}).filter((key) => key.startsWith("minecraft:recipe_"))).toEqual([
      "minecraft:recipe_furnace",
    ]);
    const body = doc?.["minecraft:recipe_furnace"] as Record<string, unknown>;
    expect(body.description).toEqual({ identifier: "myteam:migrate", group: "keep-group" });
    expect(body.input).toBe("minecraft:diamond");
    expect(body.output).toBe("minecraft:stick");
    expect(body.tags).toEqual(["furnace"]);
    expect("priority" in body).toBe(false);
  });

  it("shapedPattern keeps preferred symbols and allocates fresh ones", () => {
    const result = shapedPattern(
      ["minecraft:stick", "minecraft:diamond", "", "", "", "", "", "", ""],
      { X: { item: "minecraft:diamond" }, Y: { item: "minecraft:stick" } },
    );
    expect(result.pattern).toEqual(["YX"]);
    expect(result.key).toEqual({
      Y: { item: "minecraft:stick" },
      X: { item: "minecraft:diamond" },
    });
    const fresh = shapedPattern(["minecraft:diamond", "minecraft:stick", "minecraft:apple", "", "", "", "", "", ""]);
    expect(fresh.pattern).toEqual(["ABC"]);
    expect(Object.keys(fresh.key)).toEqual(["A", "B", "C"]);
  });

  it("emptyRecipe starts as a valid shaped draft with the crafting table station", () => {
    expect(emptyRecipe("myteam", "minecraft:torch")).toEqual({
      kind: "shaped",
      identifier: "myteam:torch",
      slots: Array(9).fill(""),
      output: "minecraft:torch",
      count: 1,
      stations: ["crafting_table"],
    });
    expect(emptyRecipe("myteam").identifier).toBe("myteam:");
  });
});

describe("recipe type migration planning", () => {
  it("allows lossless conversions without confirmation", () => {
    const single = shaped({
      slots: ["minecraft:diamond", "", "", "", "", "", "", "", ""],
    });
    const toShapeless = planRecipeKindChange(single, "shapeless");
    expect(toShapeless.requiresConfirmation).toBe(false);
    expect(toShapeless.dropped).toEqual([]);
    expect(toShapeless.next).toEqual(
      shapeless({
        identifier: "myteam:ruby_sword",
        ingredients: [{ item: "minecraft:diamond" }],
        output: "myteam:ruby_sword",
      }),
    );
    const back = planRecipeKindChange(toShapeless.next, "shaped");
    expect(back.requiresConfirmation).toBe(false);
    expect(back.next).toEqual(
      shaped({
        slots: ["minecraft:diamond", "", "", "", "", "", "", "", ""],
      }),
    );

    const oneFurnace = planRecipeKindChange(single, "furnace");
    expect(oneFurnace.requiresConfirmation).toBe(false);
    expect(oneFurnace.next).toEqual(
      furnace({
        identifier: "myteam:ruby_sword",
        input: "minecraft:diamond",
        output: "myteam:ruby_sword",
        stations: ["furnace"],
      }),
    );
    const empty = shaped({ slots: Array(9).fill("") });
    expect(planRecipeKindChange(empty, "shapeless").requiresConfirmation).toBe(false);
    expect(planRecipeKindChange(empty, "furnace").requiresConfirmation).toBe(false);
  });

  it("flags layout loss when converting multi-material shaped recipes to shapeless", () => {
    const plan = planRecipeKindChange(shaped(), "shapeless");
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.dropped.join(" ")).toContain("摆放位置");
    expect(plan.next).toEqual(
      shapeless({
        identifier: "myteam:ruby_sword",
        ingredients: [{ item: "minecraft:diamond" }, { item: "minecraft:stick" }, { item: "minecraft:stick" }],
        output: "myteam:ruby_sword",
      }),
    );
  });

  it("expands shapeless counts and flags layout changes when converting to shaped", () => {
    const plan = planRecipeKindChange(
      shapeless({
        ingredients: [
          { item: "minecraft:apple", count: 2 },
          { item: "minecraft:bowl" },
        ],
      }),
      "shaped",
    );
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.dropped.join(" ")).toContain("不限制摆放位置");
    expect(plan.next).toEqual(
      shaped({
        identifier: "myteam:fruit_bowl",
        slots: ["minecraft:apple", "minecraft:apple", "minecraft:bowl", "", "", "", "", "", ""],
        output: "minecraft:apple",
      }),
    );
  });

  it("lists every discarded material and output count when converting to furnace", () => {
    const fromShaped = planRecipeKindChange(shaped({ count: 4 }), "furnace");
    expect(fromShaped.requiresConfirmation).toBe(true);
    expect(fromShaped.dropped.join(" ")).toContain("额外材料");
    expect(fromShaped.dropped.join(" ")).toContain("产物数量 4");
    expect(fromShaped.next).toEqual(
      furnace({
        identifier: "myteam:ruby_sword",
        input: "minecraft:diamond",
        output: "myteam:ruby_sword",
      }),
    );

    const fromShapeless = planRecipeKindChange(
      shapeless({
        ingredients: [
          { item: "minecraft:apple", count: 2 },
          { item: "minecraft:bowl" },
        ],
        count: 3,
      }),
      "furnace",
    );
    expect(fromShapeless.requiresConfirmation).toBe(true);
    expect(fromShapeless.dropped.join(" ")).toContain("额外材料");
    expect(fromShapeless.dropped.join(" ")).toContain("产物数量 3");
    expect(fromShapeless.next).toEqual(
      furnace({
        identifier: "myteam:fruit_bowl",
        input: "minecraft:apple",
        output: "minecraft:apple",
      }),
    );
  });

  it("lists dropped furnace stations and defaults output count to 1 when converting back", () => {
    const toShaped = planRecipeKindChange(
      furnace({ stations: ["furnace", "smoker"] }),
      "shaped",
    );
    expect(toShaped.requiresConfirmation).toBe(true);
    expect(toShaped.dropped.join(" ")).toContain("熔炼设备标签");
    expect(toShaped.next).toEqual(
      shaped({
        identifier: "myteam:glass",
        slots: ["minecraft:sand", "", "", "", "", "", "", "", ""],
        output: "minecraft:glass",
        count: 1,
      }),
    );
    const toShapeless = planRecipeKindChange(
      furnace({ stations: ["furnace", "smoker"] }),
      "shapeless",
    );
    expect(toShapeless.requiresConfirmation).toBe(true);
    expect(toShapeless.dropped.join(" ")).toContain("smoker");
    expect(toShapeless.next).toEqual(
      shapeless({
        identifier: "myteam:glass",
        ingredients: [{ item: "minecraft:sand" }],
        output: "minecraft:glass",
        count: 1,
      }),
    );
    const emptyFurnace = furnace({ input: "", stations: [] });
    expect(planRecipeKindChange(emptyFurnace, "shaped").requiresConfirmation).toBe(false);
    expect(planRecipeKindChange(emptyFurnace, "shapeless").requiresConfirmation).toBe(false);
  });

  it("returns a no-op plan for the same kind", () => {
    const recipe: Recipe = shaped();
    const plan = planRecipeKindChange(recipe, "shaped");
    expect(plan.next).toBe(recipe);
    expect(plan.changes).toEqual([]);
    expect(plan.dropped).toEqual([]);
    expect(plan.requiresConfirmation).toBe(false);
  });

  it("never mutates the input recipe", () => {
    const recipe = shaped();
    const snapshot = JSON.parse(JSON.stringify(recipe));
    planRecipeKindChange(recipe, "furnace");
    planRecipeKindChange(recipe, "shapeless");
    expect(recipe).toEqual(snapshot);
  });
});

describe("recipe validation integration", () => {
  it("warns about unused shaped key mappings", () => {
    const vfs = project();
    vfs.writeJson("BP/recipes/unused.json", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:unused" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:diamond" }, B: { item: "minecraft:stick" } },
        result: { item: "minecraft:stick" },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    const unused = result.issues.filter((issue) => issue.code === "RECIPE_KEY_UNUSED");
    expect(unused).toHaveLength(1);
    expect(unused[0]).toMatchObject({
      severity: "warning",
      path: "BP/recipes/unused.json",
      pointer: "/minecraft:recipe_shaped/key/B",
    });
    expect(unused[0]?.message).toContain("B");
  });

  it("does not warn when every key mapping is referenced", () => {
    const vfs = project();
    writeRecipe(vfs, shaped());
    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("accepts generated recipes for all three kinds without issues", () => {
    const vfs = project();
    writeRecipe(vfs, shaped());
    writeRecipe(vfs, shapeless({ identifier: "myteam:fruit_bowl" }));
    writeRecipe(vfs, furnace({ identifier: "myteam:glass" }));
    const result = validateProject(vfs);
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("reports recipe item references and invalid values through the P0 validator", () => {
    const vfs = project();
    vfs.writeJson("BP/recipes/bad.json", {
      format_version: "1.21.50",
      "minecraft:recipe_shapeless": {
        description: { identifier: "myteam:bad" },
        tags: ["crafting_table"],
        ingredients: [{ item: "myteam:missing_item" }, { item: "Not Valid" }],
        result: { item: "minecraft:apple", count: 0 },
      },
    });
    const result = validateProject(vfs);
    expect(result.valid).toBe(false);
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain("RECIPE_ITEM_ID");
    expect(codes).toContain("RECIPE_ITEM_REFERENCE");
    expect(codes).toContain("RECIPE_COUNT");
    expect(result.issues.find((issue) => issue.code === "RECIPE_ITEM_REFERENCE")?.severity).toBe(
      "warning",
    );
  });
});

describe("recipeDocument preview", () => {
  it("builds a fresh document for new recipes without mutating the recipe", () => {
    const recipe = shaped();
    const doc = recipeDocument(recipe);
    expect(doc).toMatchObject({
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ruby_sword" },
        tags: ["crafting_table"],
        pattern: ["AB", " B"],
        result: { item: "myteam:ruby_sword", count: 1 },
      },
    });
    expect(doc).not.toBe(recipeDocument(recipe));
  });

  it("throws when changing type without the migration flag", () => {
    const original = JSON.stringify(recipeDocument(shaped()));
    expect(() => recipeDocument(furnace(), original)).toThrow("配方类型已变更");
    const migrated = recipeDocument(furnace(), original, { allowTypeChange: true });
    expect(Object.keys(migrated).filter((key) => key.startsWith("minecraft:recipe_"))).toEqual([
      "minecraft:recipe_furnace",
    ]);
  });

  it("does not mutate the VirtualFileSystem when readRecipe rejects a document", () => {
    const vfs = project();
    const text = JSON.stringify({
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:complex" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:diamond" }, B: { item: "minecraft:stick" } },
        result: { item: "minecraft:stick" },
      },
    });
    vfs.writeText("BP/recipes/complex.json", text);
    expect(() => readRecipe(text)).toThrow("没有在 pattern 中使用");
    expect(vfs.readText("BP/recipes/complex.json")).toBe(text);
  });
});
