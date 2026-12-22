import { describe, expect, it } from "vitest";
import {
  ITEM_COMPONENT_CATALOG,
  ITEM_TEXTURE_ATLAS_PATH,
  addItemToVfs,
  analyzeProject,
  batchItems,
  bindItemTexture,
  copyItem,
  createEmptyAddonProject,
  createGear,
  deleteItemFile,
  emptyRecipe,
  exportMcaddon,
  importMcaddon,
  listRegisteredItems,
  listTextureAssets,
  planTextureCleanup,
  readItemTextureAtlas,
  readProjectSettings,
  removeItemSafely,
  renameItemIdentifier,
  setItemComponent,
  textureUsers,
  updateItemMeta,
  updateProjectSettings,
  validateProject,
  writeRecipe,
} from "../src/index.js";

function sample() {
  const fs = createEmptyAddonProject({
    name: "阶段二验收",
    namespace: "audit",
    description: "引用测试",
  });
  const apple = addItemToVfs(fs, { id: "apple", namespace: "audit", displayNameZh: "苹果" });
  const pear = addItemToVfs(fs, { id: "pear", namespace: "audit", displayNameZh: "梨" });
  const recipe = emptyRecipe("audit", apple.identifier);
  recipe.slots[0] = apple.identifier;
  recipe.slots[4] = "minecraft:stick";
  const path = writeRecipe(fs, recipe);
  return { fs, apple, pear, path };
}

function assertAtomic(fs: ReturnType<typeof sample>["fs"], action: () => unknown) {
  const before = fs.toSnapshot();
  expect(action).toThrow();
  expect(fs.toSnapshot()).toEqual(before);
}

describe("indexed editing", () => {
  it("rewrites definitions and typed references, not remarks, scripts, tags, external ids or unknown files", () => {
    const { fs, apple, pear, path } = sample();
    setItemComponent(fs, pear.itemPath, "minecraft:repairable", {
      repair_items: [{ items: [apple.identifier, "other:apple"], repair_amount: 1 }],
    });
    setItemComponent(fs, pear.itemPath, "minecraft:tags", { tags: [apple.identifier] });
    const special = '{"notes":"original audit:apple","id":"audit:apple","number":9007199254740993}';
    fs.writeText("RP/extra.json", special);
    fs.writeText("BP/scripts/foo.js", "// audit:apple\r\n");
    fs.writeText("BP/functions/hello.mcfunction", "give @s audit:apple");
    fs.writeText("RP/texts/fr_FR.lang", "item.audit:apple.name=Pomme audit:apple\r\n# keep\r\n");
    fs.writeText(path, (fs.readText(path) ?? "").replace("{", `{\n  "custom":${special},`));
    const settings = readProjectSettings(fs);
    const impact = updateProjectSettings(fs, settings, { ...settings, namespace: "fruit" }, true);
    expect(impact.references).toBe(3);
    expect(impact.manual).toContain("RP/extra.json");
    expect(fs.readText("RP/extra.json")).toBe(special);
    expect(fs.readText("BP/scripts/foo.js")).toBe("// audit:apple\r\n");
    expect(fs.readText("BP/functions/hello.mcfunction")).toBe("give @s audit:apple");
    expect(fs.readText(path)).toContain(special);
    expect(fs.readText(path)?.match(/fruit:apple/g)).toHaveLength(3);
    expect(fs.readText(pear.itemPath)).toContain('"other:apple"');
    expect(fs.readText(pear.itemPath)).toContain('"audit:apple"');
    expect(fs.readText("RP/texts/fr_FR.lang")).toBe(
      "item.fruit:apple.name=Pomme audit:apple\r\n# keep\r\n",
    );
    expect(validateProject(fs).valid).toBe(true);
  });

  it("renames a file and updates escaped JSON pointers without changing recipe identifier", () => {
    const { fs, apple, path } = sample();
    fs.writeText(path, (fs.readText(path) ?? "").replaceAll('"A"', '"/"').replace('"A "', '"/ "'));
    const result = renameItemIdentifier(fs, apple.itemPath, "audit", "red");
    expect(result.references).toBe(2);
    expect(fs.has(apple.itemPath)).toBe(false);
    expect(fs.has("BP/items/red.json")).toBe(true);
    expect(fs.readText(path)).toContain('"identifier": "audit:apple"');
    expect(fs.readText(path)?.match(/audit:red/g)).toHaveLength(2);
    expect(fs.readText("RP/texts/zh_CN.lang")).toContain("item.audit:red.name=苹果");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("requires explicit review of script literals and never rewrites them or performs cleanup", () => {
    const { fs, apple, pear } = sample();
    const code = `const id = "${apple.identifier}";`;
    fs.writeText("BP/scripts/demo.js", code);
    assertAtomic(fs, () => removeItemSafely(fs, apple.itemPath, { replacement: pear.itemPath }));
    assertAtomic(fs, () =>
      removeItemSafely(fs, apple.itemPath, {
        replacement: pear.itemPath,
        allowUnresolved: true,
        cleanup: true,
      }),
    );
    removeItemSafely(fs, apple.itemPath, { replacement: pear.itemPath, allowUnresolved: true });
    expect(fs.readText("BP/scripts/demo.js")).toBe(code);
    expect(fs.has(apple.textureFilePath)).toBe(true);
  });

  it("preserves a shared language key when renaming its original owner", () => {
    const { fs, apple, pear } = sample();
    setItemComponent(fs, pear.itemPath, "minecraft:display_name", {
      value: "item.audit:apple.name",
    });
    renameItemIdentifier(fs, apple.itemPath, "audit", "green");
    expect(fs.readText("RP/texts/zh_CN.lang")).toContain("item.audit:green.name=苹果");
    expect(fs.readText("RP/texts/zh_CN.lang")).toContain("item.audit:apple.name=苹果");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("rolls back conflicts in name keys, IDs, project settings and partial gear creation", () => {
    const { fs, apple } = sample();
    assertAtomic(fs, () => renameItemIdentifier(fs, apple.itemPath, "audit", "pear"));
    fs.writeText("RP/texts/fr_FR.lang", "item.fruit:apple.name=Occupied");
    const settings = readProjectSettings(fs);
    assertAtomic(fs, () =>
      updateProjectSettings(
        fs,
        settings,
        { ...settings, name: "Changed", namespace: "fruit" },
        true,
      ),
    );
    assertAtomic(fs, () =>
      batchItems(fs, listRegisteredItems(fs), { namespace: "fruit", damage: 19, from: "", to: "" }),
    );
    addItemToVfs(fs, { namespace: "audit", id: "ruby_pickaxe", displayNameZh: "镐" });
    assertAtomic(fs, () =>
      createGear(fs, "audit", {
        prefix: "ruby",
        name: "红宝石",
        parts: ["sword", "pickaxe"],
        material: "minecraft:diamond",
        damage: 10,
        speed: 5,
        durability: 10,
        recipes: true,
      }),
    );
  });

  it("blocks dangling deletes, supports substitution and limits cleanup to the removed item's own resources", () => {
    const { fs, apple, pear, path } = sample();
    fs.writeBase64("RP/textures/items/unrelated.png", "AQID");
    assertAtomic(fs, () => deleteItemFile(fs, apple.itemPath));
    assertAtomic(fs, () => removeItemSafely(fs, apple.itemPath));
    assertAtomic(fs, () => removeItemSafely(fs, apple.itemPath, { recipes: [pear.itemPath] }));
    removeItemSafely(fs, apple.itemPath, { replacement: pear.itemPath, cleanup: true });
    expect(fs.readText(path)?.match(/audit:pear/g)).toHaveLength(2);
    expect(fs.has(apple.textureFilePath)).toBe(false);
    expect(fs.has("RP/textures/items/unrelated.png")).toBe(true);
    expect(fs.readText("RP/texts/zh_CN.lang")).not.toContain("item.audit:apple.name=");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("can remove the selected recipe while preserving a shared PNG and translation", () => {
    const { fs, apple, pear, path } = sample();
    bindItemTexture(fs, "audit", pear.itemPath, apple.textureFilePath);
    setItemComponent(fs, pear.itemPath, "minecraft:display_name", {
      value: "item.audit:apple.name",
    });
    removeItemSafely(fs, apple.itemPath, { recipes: [path], cleanup: true });
    expect(fs.has(path)).toBe(false);
    expect(fs.has(apple.textureFilePath)).toBe(true);
    expect(fs.readText("RP/texts/zh_CN.lang")).toContain("item.audit:apple.name=");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("keeps object path metadata and alternate icon slots consistent across the graph, UI and validator", () => {
    const { fs, apple, pear } = sample();
    const atlas = readItemTextureAtlas(fs);
    atlas.texture_data.audit_apple = {
      textures: { path: "RP/textures/items/apple.png", tint: "#fc0" },
    };
    fs.writeJson(ITEM_TEXTURE_ATLAS_PATH, atlas);
    setItemComponent(fs, pear.itemPath, "minecraft:icon", {
      textures: { default: pear.textureKey, dyed: apple.textureKey },
    });
    const { references: index, validation } = analyzeProject(fs);
    expect(validation.valid).toBe(true);
    const texture = index.nodes.get(apple.textureFilePath);
    if (!texture) throw new Error("missing PNG");
    expect(textureUsers(index, texture).size).toBe(2);
    expect(
      listTextureAssets(fs, index).find((x) => x.path === apple.textureFilePath)?.itemCount,
    ).toBe(2);
    expect(listRegisteredItems(fs, apple.itemPath)[0]?.texturePath).toBe(apple.textureFilePath);
    expect(planTextureCleanup(fs).orphanAssets).toHaveLength(0);
    fs.delete(apple.textureFilePath);
    const problems = validateProject(fs).issues;
    expect(problems.find((i) => i.code === "MISSING_TEXTURE_FILE")?.pointer).toBe(
      "/texture_data/audit_apple/textures/path",
    );
    expect(JSON.stringify(problems)).not.toContain("[object Object]");
  });

  it("detaches a shared translation when editing the owner and preserves the other item's name", () => {
    const { fs, apple, pear } = sample();
    setItemComponent(fs, pear.itemPath, "minecraft:display_name", {
      value: "item.audit:apple.name",
    });
    updateItemMeta(fs, apple.itemPath, { displayNameZh: "青苹果" });
    expect(listRegisteredItems(fs, apple.itemPath)[0]?.displayNameZh).toBe("青苹果");
    expect(listRegisteredItems(fs, pear.itemPath)[0]?.displayNameZh).toBe("苹果");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("does not rewrite arbitrary fields in a known recipe with an identical string", () => {
    const { fs, apple, path } = sample();
    const doc = JSON.parse(fs.readText(path) ?? "");
    doc["minecraft:recipe_shaped"].base = apple.identifier;
    doc["minecraft:recipe_shaped"].key.B = { tag: "minecraft:planks" };
    fs.writeJson(path, doc);
    renameItemIdentifier(fs, apple.itemPath, "audit", "red");
    expect(JSON.parse(fs.readText(path) ?? "")["minecraft:recipe_shaped"].base).toBe("audit:apple");
    expect(validateProject(fs).valid).toBe(true);
  });

  it("uses the same collision-safe key allocation for copied items", () => {
    const { fs, apple } = sample();
    const atlas = readItemTextureAtlas(fs);
    atlas.texture_data.audit_copy = { textures: "textures/items/apple" };
    fs.writeJson(ITEM_TEXTURE_ATLAS_PATH, atlas);
    const item = listRegisteredItems(fs, apple.itemPath)[0];
    if (!item) throw new Error("missing source");
    copyItem(fs, item, "audit", "copy", "副本", "Copy", true, true);
    expect(readItemTextureAtlas(fs).texture_data.audit_copy?.textures).toBe("textures/items/apple");
    expect(readItemTextureAtlas(fs).texture_data.audit_copy_2?.textures).toBe(
      "textures/items/copy",
    );
  });

  it("round-trips imported files, unsupported recipes, scripts, binary assets and custom fields after editing", () => {
    const { fs, apple, path } = sample();
    fs.writeJson("BP/recipes/custom.json", {
      "minecraft:recipe_custom": {
        description: { identifier: "audit:custom" },
        input: "audit:apple",
      },
    });
    fs.writeBinary("RP/audio/raw.bin", new Uint8Array([1, 2, 0, 255]));
    fs.writeText("BP/scripts/test.js", "\ufeffconst note = 'audit:apple';\r\n");
    fs.writeBinary("RP/notes.txt", new Uint8Array([0x81, 0xff, 0]));
    fs.writeJson("RP/misc/custom.json", { foo: [1, 2, { source: "audit:apple" }] });
    const imported = importMcaddon(exportMcaddon(fs));
    renameItemIdentifier(imported, apple.itemPath, "audit", "red");
    const output = importMcaddon(exportMcaddon(imported));
    for (const file of fs.listFiles()) {
      if ([apple.itemPath, path, "RP/texts/zh_CN.lang", "RP/texts/en_US.lang"].includes(file))
        continue;
      expect(output.readBytes(file), file).toEqual(fs.readBytes(file));
    }
    expect(output.readText(path)).toContain("audit:red");
    expect(validateProject(output).unchecked).toContain("BP/recipes/custom.json");
  });
});

describe("extended catalog", () => {
  it("accepts all default component shapes", () => {
    const { fs, apple } = sample();
    for (const spec of ITEM_COMPONENT_CATALOG) {
      if (["minecraft:icon", "minecraft:display_name"].includes(spec.id)) continue;
      setItemComponent(fs, apple.itemPath, spec.id, spec.defaultValue);
    }
    expect(validateProject(fs).issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it.each([
    [
      "digger",
      { destroy_speeds: [{ block: "minecraft:stone", speed: -2 }] },
      "destroy_speeds/0/speed",
    ],
    ["repairable", { repair_items: [{ items: [], repair_amount: 2 }] }, "repair_items/0/items"],
    [
      "shooter",
      { ammunition: [{ item: "minecraft:arrow", use_offhand: "yes" }] },
      "ammunition/0/use_offhand",
    ],
    ["record", { sound_event: "record.cat", comparator_signal: 16 }, "comparator_signal"],
    ["entity_placer", { entity: 42 }, "entity"],
  ])("rejects invalid nested values for %s", (id, value, field) => {
    const { fs, apple } = sample();
    setItemComponent(fs, apple.itemPath, `minecraft:${id}`, value);
    expect(
      validateProject(fs).issues.some(
        (i) => i.severity === "error" && i.pointer?.endsWith(`/${field}`),
      ),
    ).toBe(true);
  });
});
