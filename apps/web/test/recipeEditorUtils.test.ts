import { describe, expect, it } from "vitest";
import {
  type FurnaceRecipe,
  type ShapedRecipe,
  type ShapelessRecipe,
  type ValidationIssue,
  VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
  writeRecipe,
} from "@mc-studio/bedrock";
import {
  autoRecipeIdentifier,
  classifyMaterial,
  collectProjectMaterials,
  countInputUsage,
  deriveGridSize,
  filterMaterials,
  formatOutputSummary,
  gridIndices,
  gridSizeChange,
  indexProjectMaterials,
  issueFocusTarget,
  listPreservedFields,
  recipeTypeKey,
  shapedPreview,
  shapelessStats,
  slotLabel,
  slotPosition,
  stationLabel,
  validateRecipeDraft,
} from "../src/components/recipe-editor/recipeEditorUtils.js";

function projectVfs() {
  const vfs = createEmptyAddonProject({
    name: "Recipe Workspace Test",
    description: "recipe editor utils",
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

function shaped(overrides: Partial<ShapedRecipe> = {}): ShapedRecipe {
  return {
    kind: "shaped",
    identifier: "myteam:ruby_sword",
    slots: [
      "minecraft:diamond",
      "minecraft:stick",
      "",
      "",
      "minecraft:stick",
      "",
      "",
      "",
      "",
    ],
    output: "myteam:ruby_sword",
    count: 1,
    stations: ["crafting_table"],
    ...overrides,
  };
}

function shapeless(overrides: Partial<ShapelessRecipe> = {}): ShapelessRecipe {
  return {
    kind: "shapeless",
    identifier: "myteam:ruby_sword",
    ingredients: [{ item: "minecraft:stick" }, { item: "minecraft:diamond", count: 2 }],
    output: "myteam:ruby_sword",
    count: 1,
    stations: ["crafting_table"],
    ...overrides,
  };
}

function furnace(overrides: Partial<FurnaceRecipe> = {}): FurnaceRecipe {
  return {
    kind: "furnace",
    identifier: "myteam:charcoal",
    input: "minecraft:oak_log",
    output: "minecraft:charcoal",
    stations: ["furnace"],
    ...overrides,
  };
}

function issue(partial: Partial<ValidationIssue>): ValidationIssue {
  return {
    severity: "error",
    code: "TEST",
    title: "测试问题",
    message: "测试消息",
    path: "BP/recipes/ruby_sword.json",
    ...partial,
  };
}

describe("classifyMaterial", () => {
  const snapshot = projectVfs().toSnapshot();
  const list = collectProjectMaterials(snapshot);
  const map = indexProjectMaterials(list);

  it("collects registered project items with their display name and path", () => {
    const item = list.find((entry) => entry.id === "myteam:ruby_sword");
    expect(item).toBeDefined();
    expect(item?.name).toBe("红宝石剑");
    expect(item?.path).toBe("BP/items/ruby_sword.json");
    expect(map.get("myteam:ruby_sword")?.id).toBe("myteam:ruby_sword");
  });

  it("marks empty and malformed ids as invalid", () => {
    const empty = classifyMaterial("", map);
    expect(empty.source).toBe("invalid");
    expect(empty.valid).toBe(false);
    expect(empty.name).toBe("未填写");
    expect(empty.badge).toBe("无法识别的 ID");
    expect(empty.tone).toBe("red");

    const malformed = classifyMaterial("Diamond", map);
    expect(malformed.source).toBe("invalid");
    expect(malformed.valid).toBe(false);
    expect(malformed.tone).toBe("red");
  });

  it("recognises project items, known vanilla materials, unknown vanilla ids and custom ids", () => {
    const project = classifyMaterial("myteam:ruby_sword", map);
    expect(project.source).toBe("project");
    expect(project.valid).toBe(true);
    expect(project.name).toBe("红宝石剑");
    expect(project.badge).toBe("项目物品");
    expect(project.tone).toBe("emerald");
    expect(project.projectPath).toBe("BP/items/ruby_sword.json");

    const vanilla = classifyMaterial("minecraft:diamond", map);
    expect(vanilla.source).toBe("vanilla");
    expect(vanilla.valid).toBe(true);
    expect(vanilla.name).toBe("钻石");
    expect(vanilla.category).toBe("gem");
    expect(vanilla.categoryLabel).toBe("宝石与晶体");
    expect(vanilla.badge).toBe("已知原版");
    expect(vanilla.tone).toBe("sky");

    const unknown = classifyMaterial("minecraft:totally_unknown_item", map);
    expect(unknown.source).toBe("unknown");
    expect(unknown.valid).toBe(true);
    expect(unknown.badge).toBe("未收录的原版 ID");
    expect(unknown.tone).toBe("amber");

    const custom = classifyMaterial("otherpack:magic_dust", map);
    expect(custom.source).toBe("custom");
    expect(custom.valid).toBe(true);
    expect(custom.name).toBe("magic_dust");
    expect(custom.badge).toBe("自定义 ID");
    expect(custom.tone).toBe("amber");
  });
});

describe("filterMaterials", () => {
  const snapshot = projectVfs().toSnapshot();
  const list = collectProjectMaterials(snapshot);

  it("searches project and vanilla materials by id or localized name", () => {
    const all = filterMaterials(list, "", "all");
    expect(all.project.some((item) => item.id === "myteam:ruby_sword")).toBe(true);
    expect(all.vanilla.some((item) => item.id === "minecraft:diamond")).toBe(true);

    const byName = filterMaterials(list, "钻石", "all");
    expect(byName.vanilla.some((item) => item.id === "minecraft:diamond")).toBe(true);
    expect(byName.project).toHaveLength(0);

    const byId = filterMaterials(list, "ruby", "all");
    expect(byId.project.map((item) => item.id)).toEqual(["myteam:ruby_sword"]);
  });

  it("filters by project source or vanilla category", () => {
    const projectOnly = filterMaterials(list, "", "project");
    expect(projectOnly.vanilla).toHaveLength(0);
    expect(projectOnly.project.map((item) => item.id)).toEqual(["myteam:ruby_sword"]);

    const gems = filterMaterials(list, "", "gem");
    expect(gems.project).toHaveLength(0);
    expect(gems.vanilla.length).toBeGreaterThan(0);
    expect(gems.vanilla.every((item) => item.category === "gem")).toBe(true);
    expect(gems.vanilla.some((item) => item.id === "minecraft:diamond")).toBe(true);

    const none = filterMaterials(list, "zzzz-no-match", "all");
    expect(none.project).toHaveLength(0);
    expect(none.vanilla).toHaveLength(0);
  });
});

describe("grid helpers", () => {
  it("derives the smallest grid size that contains all placed materials", () => {
    expect(deriveGridSize(Array(9).fill(""))).toBe(3);
    expect(deriveGridSize(Array(9).fill(""), 1)).toBe(1);
    expect(deriveGridSize(["minecraft:stick", "", "", "", "", "", "", "", ""])).toBe(1);
    expect(deriveGridSize(["", "", "", "", "minecraft:stick", "", "", "", ""])).toBe(2);
    expect(deriveGridSize(["", "", "", "minecraft:stick", "", "", "", "", ""])).toBe(2);
    expect(deriveGridSize(["", "", "", "", "", "", "", "", "minecraft:stick"])).toBe(3);
  });

  it("maps grid sizes to slot indices and positions", () => {
    expect(gridIndices(1)).toEqual([0]);
    expect(gridIndices(2)).toEqual([0, 1, 3, 4]);
    expect(gridIndices(3)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(slotPosition(4)).toEqual({ row: 2, col: 2 });
    expect(slotLabel(5)).toBe("第 2 行第 3 列");
  });

  it("reports and clears materials removed by shrinking the grid", () => {
    const slots = ["a", "", "", "", "b", "", "", "", "c"];
    const shrink = gridSizeChange(slots, 2);
    expect(shrink.nextSlots[4]).toBe("b");
    expect(shrink.nextSlots[8]).toBe("");
    expect(shrink.cleared).toEqual([{ index: 8, item: "c" }]);

    const grow = gridSizeChange(shrink.nextSlots, 3);
    expect(grow.cleared).toEqual([]);
    expect(grow.nextSlots).toEqual(shrink.nextSlots);
  });
});

describe("shapelessStats and countInputUsage", () => {
  it("separates input amount, distinct kinds and output count", () => {
    const stats = shapelessStats(
      [
        { item: "minecraft:stick" },
        { item: "minecraft:diamond", count: 2 },
        { item: "minecraft:diamond" },
        { item: "" },
      ],
      3,
    );
    expect(stats.entries).toBe(4);
    expect(stats.totalInput).toBe(4);
    expect(stats.distinct).toBe(2);
    expect(stats.outputCount).toBe(3);
  });

  it("counts only recipe inputs for an item", () => {
    const shapedRecipe = shaped({
      slots: ["minecraft:stick", "", "minecraft:stick", "", "minecraft:stick", "", "", "", ""],
    });
    expect(countInputUsage(shapedRecipe, "minecraft:stick")).toBe(3);
    expect(countInputUsage(shapedRecipe, "minecraft:diamond")).toBe(0);

    const shapelessRecipe = shapeless({
      ingredients: [
        { item: "minecraft:diamond", count: 2 },
        { item: "minecraft:diamond" },
        { item: "minecraft:stick" },
      ],
    });
    expect(countInputUsage(shapelessRecipe, "minecraft:diamond")).toBe(3);
    expect(countInputUsage(furnace(), "minecraft:oak_log")).toBe(1);
    expect(countInputUsage(furnace(), "minecraft:sand")).toBe(0);
    expect(countInputUsage(furnace(), "")).toBe(0);
  });
});

describe("issueFocusTarget", () => {
  const rawDoc = {
    "minecraft:recipe_shaped": {
      pattern: ["ABA"],
      key: {
        A: { item: "minecraft:diamond" },
        B: { item: "minecraft:stick" },
      },
    },
  };

  it("maps field pointers to visual editor targets", () => {
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped/description/identifier" }))).toEqual({
      type: "identifier",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped/tags" }))).toEqual({
      type: "stations",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped/result/count" }))).toEqual({
      type: "count",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped/result/item" }))).toEqual({
      type: "output",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_furnace/input" }))).toEqual({
      type: "input",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_furnace/output" }))).toEqual({
      type: "output",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped/pattern/0" }))).toEqual({
      type: "grid",
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shapeless/ingredients/1/item" }))).toEqual({
      type: "ingredient",
      index: 1,
    });
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shapeless/ingredients" }))).toEqual({
      type: "ingredients",
    });
  });

  it("maps shaped key issues to the cell using the material symbol", () => {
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
    expect(
      issueFocusTarget(
        issue({ pointer: "/minecraft:recipe_shaped/key/B/item" }),
        recipe,
        rawDoc,
      ),
    ).toEqual({ type: "cell", index: 1 });
    expect(
      issueFocusTarget(
        issue({ pointer: "/minecraft:recipe_shaped/key/A" }),
        recipe,
        rawDoc,
      ),
    ).toEqual({ type: "cell", index: 0 });
    expect(
      issueFocusTarget(
        issue({ pointer: "/minecraft:recipe_shaped/key/Z" }),
        recipe,
        rawDoc,
      ),
    ).toEqual({ type: "grid" });
  });

  it("ignores issues without a recipe pointer", () => {
    expect(issueFocusTarget(issue({ pointer: undefined }))).toBeNull();
    expect(issueFocusTarget(issue({ pointer: "/minecraft:recipe_shaped" }))).toBeNull();
    expect(issueFocusTarget(issue({ pointer: "/format_version" }))).toBeNull();
  });
});

describe("validateRecipeDraft", () => {
  it("passes valid shaped, shapeless and furnace drafts using the P0 validator", () => {
    const snapshot = projectVfs().toSnapshot();
    const shapedResult = validateRecipeDraft(snapshot, null, shaped());
    expect(shapedResult.issues).toEqual([]);
    expect(shapedResult.counts).toEqual({ error: 0, warning: 0, info: 0 });

    const shapelessResult = validateRecipeDraft(snapshot, null, shapeless());
    expect(shapelessResult.issues).toEqual([]);

    const furnaceResult = validateRecipeDraft(snapshot, null, furnace());
    expect(furnaceResult.issues).toEqual([]);
  });

  it("surfaces P0 errors with pointers for invalid output, empty shaped grid and missing furnace input", () => {
    const snapshot = projectVfs().toSnapshot();

    const invalidOutput = validateRecipeDraft(snapshot, null, shaped({ output: "Bad ID" }));
    const outputIssue = invalidOutput.issues.find((entry) => entry.code === "RECIPE_ITEM_ID");
    expect(outputIssue?.severity).toBe("error");
    expect(outputIssue?.pointer).toBe("/minecraft:recipe_shaped/result/item");
    expect(issueFocusTarget(outputIssue ?? issue({}))).toEqual({ type: "output" });

    const emptyGrid = validateRecipeDraft(
      snapshot,
      null,
      shaped({ slots: Array(9).fill("") }),
    );
    const patternIssue = emptyGrid.issues.find((entry) => entry.code === "RECIPE_PATTERN");
    expect(patternIssue?.severity).toBe("error");
    expect(issueFocusTarget(patternIssue ?? issue({}))).toEqual({ type: "grid" });

    const missingInput = validateRecipeDraft(snapshot, null, furnace({ input: "" }));
    const furnaceIssue = missingInput.issues.find((entry) => entry.code === "RECIPE_FURNACE_FIELD");
    expect(furnaceIssue?.severity).toBe("error");
    expect(issueFocusTarget(furnaceIssue ?? issue({}))).toEqual({ type: "input" });
  });

  it("reports duplicate identifiers against existing recipe files", () => {
    const vfs = projectVfs();
    writeRecipe(vfs, furnace({ identifier: "myteam:dup_recipe" }));
    const result = validateRecipeDraft(
      vfs.toSnapshot(),
      null,
      shaped({ identifier: "myteam:dup_recipe" }),
    );
    const duplicate = result.issues.find((entry) => entry.code === "RECIPE_DUPLICATE_IDENTIFIER");
    expect(duplicate?.severity).toBe("error");
    expect(duplicate?.path).toBe("BP/recipes/__draft__.json");
    expect(duplicate?.message).toContain("BP/recipes/dup_recipe.json");
    expect(duplicate?.pointer).toBe("/minecraft:recipe_shaped/description/identifier");
    expect(issueFocusTarget(duplicate ?? issue({}))).toEqual({ type: "identifier" });
  });

  it("reports a new recipe whose generated file name already exists", () => {
    const vfs = projectVfs();
    vfs.writeJson("BP/recipes/torch.json", {
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:existing_torch" },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:stick" } },
        result: { item: "myteam:ruby_sword" },
      },
    });
    const result = validateRecipeDraft(
      vfs.toSnapshot(),
      null,
      shaped({ identifier: "myteam:torch" }),
    );
    const conflict = result.issues.find((entry) => entry.code === "RECIPE_FILE_EXISTS");
    expect(conflict?.severity).toBe("error");
    expect(conflict?.message).toContain("BP/recipes/torch.json");
    expect(issueFocusTarget(conflict ?? issue({}))).toEqual({ type: "identifier" });
  });

  it("validates an existing recipe against its original document and preserves unknown fields", () => {
    const vfs = projectVfs();
    vfs.writeJson("BP/recipes/ruby_sword.json", {
      format_version: "1.21.50",
      "x:custom": { keep: true },
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ruby_sword", priority: 5 },
        tags: ["crafting_table"],
        pattern: ["AB"],
        key: {
          A: { item: "minecraft:diamond" },
          B: { item: "minecraft:stick" },
        },
        result: { item: "myteam:ruby_sword" },
        "x:body": "keep",
      },
    });
    const result = validateRecipeDraft(vfs.toSnapshot(), "BP/recipes/ruby_sword.json", shaped());
    expect(result.issues).toEqual([]);
    const preview = shapedPreview(shaped(), vfs.readText("BP/recipes/ruby_sword.json"));
    expect(preview.pattern).toEqual(["AB", " B"]);
    expect(preview.key).toEqual({
      A: { item: "minecraft:diamond" },
      B: { item: "minecraft:stick" },
    });
  });
});

describe("listPreservedFields and shapedPreview", () => {
  it("lists unknown top-level, body and description fields that the visual editor keeps", () => {
    const raw = JSON.stringify({
      format_version: "1.21.50",
      "x:custom": 1,
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ruby_sword", priority: 2 },
        tags: ["crafting_table"],
        pattern: ["A"],
        key: { A: { item: "minecraft:stick" } },
        result: { item: "myteam:ruby_sword" },
        "x:body": true,
      },
    });
    expect(listPreservedFields(raw, "shaped")).toEqual({
      topLevel: ["x:custom"],
      body: ["x:body"],
      description: ["priority"],
    });
    expect(listPreservedFields(raw, "furnace")).toEqual({
      topLevel: ["x:custom"],
      body: [],
      description: [],
    });
    expect(listPreservedFields(undefined, "shaped")).toEqual({
      topLevel: [],
      body: [],
      description: [],
    });
    expect(listPreservedFields("{not json", "shaped")).toEqual({
      topLevel: [],
      body: [],
      description: [],
    });
  });

  it("keeps every pattern symbol mapped and every key referenced", () => {
    const draft = shaped({
      slots: [
        "minecraft:diamond",
        "minecraft:diamond",
        "",
        "minecraft:stick",
        "",
        "",
        "",
        "",
        "",
      ],
    });
    const preview = shapedPreview(draft);
    expect(preview.pattern.length).toBeGreaterThan(0);
    const used = new Set(
      preview.pattern.flatMap((row) => row.split("")).filter((symbol) => symbol !== " "),
    );
    expect(used).toEqual(new Set(Object.keys(preview.key)));
    expect(Object.values(preview.key).map((entry) => entry.item).sort()).toEqual([
      "minecraft:diamond",
      "minecraft:stick",
    ]);
  });

  it("reuses original key symbols when the material mapping is unchanged", () => {
    const originalRaw = JSON.stringify({
      format_version: "1.21.50",
      "minecraft:recipe_shaped": {
        description: { identifier: "myteam:ruby_sword" },
        tags: ["crafting_table"],
        pattern: ["##", "S "],
        key: {
          "#": { item: "minecraft:diamond" },
          S: { item: "minecraft:stick" },
        },
        result: { item: "myteam:ruby_sword" },
      },
    });
    const draft = shaped({
      slots: [
        "minecraft:diamond",
        "minecraft:diamond",
        "",
        "minecraft:stick",
        "",
        "",
        "",
        "",
        "",
      ],
    });
    const preview = shapedPreview(draft, originalRaw);
    expect(preview.pattern).toEqual(["##", "S "]);
    expect(preview.key["#"]).toEqual({ item: "minecraft:diamond" });
    expect(preview.key.S).toEqual({ item: "minecraft:stick" });
  });
});

describe("misc formatting helpers", () => {
  it("builds identifiers, output summaries, station labels and type keys", () => {
    expect(autoRecipeIdentifier("myteam", "minecraft:torch")).toBe("myteam:torch");
    expect(autoRecipeIdentifier("myteam", "weird")).toBe("myteam:weird");
    expect(formatOutputSummary(shaped({ count: 4 }))).toBe("myteam:ruby_sword × 4");
    expect(formatOutputSummary(shapeless({ count: 2 }))).toBe("myteam:ruby_sword × 2");
    expect(formatOutputSummary(furnace())).toBe("minecraft:charcoal");
    expect(stationLabel("blast_furnace")).toBe("高炉");
    expect(stationLabel("custom_station")).toBe("custom_station");
    expect(recipeTypeKey("shaped")).toBe("minecraft:recipe_shaped");
    expect(recipeTypeKey("shapeless")).toBe("minecraft:recipe_shapeless");
    expect(recipeTypeKey("furnace")).toBe("minecraft:recipe_furnace");
    expect(VirtualFileSystem.fromSnapshot(projectVfs().toSnapshot()).has("BP/items/ruby_sword.json")).toBe(true);
  });
});
