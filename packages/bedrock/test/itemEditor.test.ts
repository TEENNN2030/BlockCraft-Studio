import { describe, expect, it } from "vitest";
import {
  ITEM_COMPONENT_CATALOG,
  addItemToVfs,
  createEmptyAddonProject,
  deleteItemFile,
  getItemComponentSpec,
  listRegisteredItems,
  parseItemDocument,
  removeItemComponent,
  setItemComponent,
  updateItemMeta,
  validateProject,
} from "../src/index.js";

describe("Item component catalog & GUI editor engine", () => {
  it("provides Chinese labels and explanations for every catalog component and field", () => {
    expect(ITEM_COMPONENT_CATALOG.length).toBeGreaterThanOrEqual(15);
    for (const spec of ITEM_COMPONENT_CATALOG) {
      expect(spec.id.startsWith("minecraft:")).toBe(true);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.summary.length).toBeGreaterThan(0);
      expect(spec.fields.length).toBeGreaterThan(0);
      for (const field of spec.fields) {
        expect(field.label.length).toBeGreaterThan(0);
        expect(field.description.length).toBeGreaterThan(0);
      }
    }
  });

  it("adds, updates, and removes components while keeping VFS valid", () => {
    const vfs = createEmptyAddonProject({
      name: "Designer Pack",
      description: "Component GUI test",
      namespace: "design",
    });

    const { itemPath } = addItemToVfs(vfs, {
      namespace: "design",
      id: "flame_apple",
      displayNameZh: "烈焰苹果",
    });

    const foodSpec = getItemComponentSpec("minecraft:food");
    expect(foodSpec).toBeDefined();

    // Add food & glint components
    setItemComponent(vfs, itemPath, "minecraft:food", {
      nutrition: 8,
      saturation_modifier: 1.0,
      can_always_eat: true,
    });
    setItemComponent(vfs, itemPath, "minecraft:glint", true);

    // Update metadata and lang
    updateItemMeta(vfs, itemPath, {
      menuCategory: "nature",
      displayNameZh: "超级烈焰苹果",
      displayNameEn: "Super Flame Apple",
    });

    const parsed = parseItemDocument(vfs, itemPath);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.doc.menuCategory).toBe("nature");
      expect(parsed.doc.displayNameZh).toBe("超级烈焰苹果");
      expect(parsed.doc.displayNameEn).toBe("Super Flame Apple");
      expect(parsed.doc.components["minecraft:glint"]).toBe(true);
      expect(parsed.doc.components["minecraft:food"]).toEqual({
        nutrition: 8,
        saturation_modifier: 1.0,
        can_always_eat: true,
      });
    }

    // Remove glint component
    removeItemComponent(vfs, itemPath, "minecraft:glint");
    const afterRemove = parseItemDocument(vfs, itemPath);
    expect(afterRemove.ok).toBe(true);
    if (afterRemove.ok) {
      expect(afterRemove.doc.components["minecraft:glint"]).toBeUndefined();
    }

    expect(validateProject(vfs).valid).toBe(true);
  });

  it("lists all registered items with resolved icon base64 and handles broken JSON", () => {
    const vfs = createEmptyAddonProject({
      name: "Catalog Pack",
      description: "List items test",
      namespace: "cat",
    });

    addItemToVfs(vfs, {
      namespace: "cat",
      id: "ice_wand",
      displayNameZh: "寒冰法杖",
      displayNameEn: "Ice Wand",
      category: "equipment",
      damage: 8,
    });
    vfs.writeText("BP/items/broken.json", "{ bad json");

    const items = listRegisteredItems(vfs);
    expect(items).toHaveLength(2);

    const wand = items.find((i) => i.identifier === "cat:ice_wand");
    expect(wand).toBeDefined();
    expect(wand?.displayNameZh).toBe("寒冰法杖");
    expect(wand?.iconBase64).toBeTruthy();
    expect(wand?.texturePath).toBe("RP/textures/items/ice_wand.png");

    const broken = items.find((i) => i.path === "BP/items/broken.json");
    expect(broken?.parseError).toBeTruthy();

    expect(deleteItemFile(vfs, "BP/items/broken.json")).toBe(true);
    expect(listRegisteredItems(vfs)).toHaveLength(1);
  });
});
