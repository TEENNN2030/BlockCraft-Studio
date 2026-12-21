import { describe, expect, it } from "vitest";
import {
  VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
  exportMcaddon,
  importMcaddon,
  validateProject,
} from "../src/index.js";

describe("@mc-studio/bedrock core pipeline", () => {
  it("creates a valid empty addon project with linked BP and RP manifests", () => {
    const vfs = createEmptyAddonProject({
      name: "Test Pack",
      description: "Smoke test addon",
      namespace: "myteam",
    });

    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(vfs.has("BP/manifest.json")).toBe(true);
    expect(vfs.has("RP/manifest.json")).toBe(true);
  });

  it("adds an item, registers texture/lang, validates, and round-trips through .mcaddon zip", () => {
    const vfs = createEmptyAddonProject({
      name: "Ruby Gear",
      description: "Custom weapons",
      namespace: "ruby",
    });

    const added = addItemToVfs(vfs, {
      namespace: "ruby",
      id: "ruby_sword",
      displayNameZh: "红宝石剑",
      displayNameEn: "Ruby Sword",
      category: "equipment",
      maxStackSize: 1,
      damage: 12,
      durability: 1500,
      handEquipped: true,
    });

    expect(added.identifier).toBe("ruby:ruby_sword");
    expect(vfs.has("BP/items/ruby_sword.json")).toBe(true);
    expect(vfs.has("RP/textures/items/ruby_sword.png")).toBe(true);
    expect(vfs.readText("RP/texts/zh_CN.lang")).toContain("item.ruby:ruby_sword.name=红宝石剑");

    const validation = validateProject(vfs);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toHaveLength(0);

    // Export and re-import
    const archiveBytes = exportMcaddon(vfs);
    expect(archiveBytes.byteLength).toBeGreaterThan(0);

    const reimported = importMcaddon(archiveBytes);
    expect(reimported.listFiles()).toEqual(vfs.listFiles());
    expect(validateProject(reimported).valid).toBe(true);
  });

  it("catches missing texture files and malformed JSON during validation", () => {
    const vfs = createEmptyAddonProject({
      name: "Broken Pack",
      description: "Error test",
      namespace: "broken",
    });

    addItemToVfs(vfs, {
      namespace: "broken",
      id: "ghost_blade",
      displayNameZh: "幽灵刃",
      createPlaceholderTexture: false,
    });

    const missingTexResult = validateProject(vfs);
    expect(missingTexResult.valid).toBe(false);
    expect(missingTexResult.issues.some((i) => i.code === "MISSING_TEXTURE_FILE")).toBe(true);

    vfs.writeText("BP/items/bad.json", "{ not valid json");
    const badJsonResult = validateProject(vfs);
    expect(badJsonResult.issues.some((i) => i.code === "JSON_SYNTAX")).toBe(true);
  });

  it("rejects path traversal in VirtualFileSystem", () => {
    const vfs = new VirtualFileSystem();
    expect(() => vfs.writeText("../secret.txt", "nope")).toThrow();
    expect(() => vfs.writeText("BP/../../escape.json", "{}")).toThrow();
  });
});
