import { describe, expect, it } from "vitest";
import {
  ITEM_TEMPLATES,
  ITEM_TEXTURE_ATLAS_PATH,
  PLACEHOLDER_PNG_BASE64,
  addItemToVfs,
  assignTextureToItem,
  cleanupUnusedTextures,
  createEmptyAddonProject,
  createItemFromTemplate,
  deleteTextureAsset,
  planTextureCleanup,
  readItemTextureAtlas,
  validateProject,
} from "../src/index.js";

const project = () =>
  createEmptyAddonProject({ name: "Audit", namespace: "audit", description: "" });
const apple = { namespace: "audit", id: "apple", displayNameZh: "苹果" };
const spare = "RP/textures/items/spare.png";

describe("safe creation and cleanup", () => {
  it("reserves existing keys and PNG paths independently when applying a template", () => {
    const vfs = project();
    const old = addItemToVfs(vfs, apple);
    const atlas = readItemTextureAtlas(vfs);
    atlas.texture_data = { audit_berry: { textures: "textures/items/apple" } };
    vfs.writeJson(ITEM_TEXTURE_ATLAS_PATH, atlas);
    vfs.writeText(
      old.itemPath,
      vfs.readText(old.itemPath)?.replace("audit_apple", "audit_berry") ?? "",
    );
    vfs.writeBase64("RP/textures/items/berry.png", PLACEHOLDER_PNG_BASE64);
    const template = ITEM_TEMPLATES[0];
    if (!template) throw new Error("missing template");
    const created = createItemFromTemplate(vfs, { ...apple, id: "berry", templateId: template.id });
    expect(created.textureKey).toBe("audit_berry_2");
    expect(created.textureFilePath).toBe("RP/textures/items/berry_2.png");
    expect(readItemTextureAtlas(vfs).texture_data.audit_berry?.textures).toBe(
      "textures/items/apple",
    );
    cleanupUnusedTextures(vfs);
    expect(vfs.has(old.textureFilePath)).toBe(true);
    expect(validateProject(vfs).valid).toBe(true);
  });

  it("rejects collisions in files, nested identifiers and language keys before writing", () => {
    const vfs = project();
    const old = addItemToVfs(vfs, apple);
    const expectUnchanged = () => {
      const before = vfs.toSnapshot();
      expect(() => addItemToVfs(vfs, apple)).toThrow();
      expect(vfs.toSnapshot()).toEqual(before);
    };
    expectUnchanged();
    vfs.writeText("BP/items/sub/other.json", vfs.readText(old.itemPath) ?? "");
    vfs.delete(old.itemPath);
    expectUnchanged();
    vfs.delete("BP/items/sub/other.json");
    expectUnchanged();
  });

  it.each(["{", "null", '{"texture_data":{"bad":{"textures":42}}}'])(
    "doesn't overwrite a broken atlas: %s",
    (raw) => {
      const vfs = project();
      const old = addItemToVfs(vfs, apple);
      vfs.writeBase64(spare, PLACEHOLDER_PNG_BASE64);
      vfs.writeText(ITEM_TEXTURE_ATLAS_PATH, raw);
      const initial = vfs.toSnapshot();
      expect(() => addItemToVfs(vfs, { ...apple, id: "berry" })).toThrow();
      expect(() =>
        assignTextureToItem(vfs, {
          itemPath: old.itemPath,
          texturePath: spare,
          namespace: "audit",
        }),
      ).toThrow();
      expect(planTextureCleanup(vfs).blocked).toBeTruthy();
      cleanupUnusedTextures(vfs);
      expect(vfs.toSnapshot()).toEqual(initial);
    },
  );

  it("protects entity textures and refuses deletion when imports contain unknown references", () => {
    const vfs = project();
    const path = "RP/textures/entity/fox.png";
    vfs.writeBase64(path, PLACEHOLDER_PNG_BASE64);
    vfs.writeBase64(spare, PLACEHOLDER_PNG_BASE64);
    expect(planTextureCleanup(vfs).orphanAssets.map((a) => a.path)).toEqual([spare]);
    expect(() => deleteTextureAsset(vfs, path)).toThrow();
    vfs.writeJson("RP/entity/fox.entity.json", {
      "minecraft:client_entity": {
        description: { textures: { default: "textures/entity/fox", alt: "textures/items/spare" } },
      },
    });
    expect(() => deleteTextureAsset(vfs, spare)).toThrow();
    expect(cleanupUnusedTextures(vfs).removedFiles).toEqual([]);
    expect(vfs.has(path)).toBe(true);
  });

  it("pauses cleanup while an item is incomplete and protects a direct path reference", () => {
    const vfs = project();
    const old = addItemToVfs(vfs, apple);
    vfs.writeBase64(spare, PLACEHOLDER_PNG_BASE64);
    const raw = vfs.readText(old.itemPath) ?? "";
    vfs.writeText(old.itemPath, "{");
    expect(cleanupUnusedTextures(vfs).removedFiles).toEqual([]);
    vfs.writeJson(old.itemPath, { ...JSON.parse(raw), extra: "textures/items/spare" });
    expect(cleanupUnusedTextures(vfs).removedFiles).toEqual([]);
    vfs.writeText(old.itemPath, raw);
    expect(cleanupUnusedTextures(vfs).removedFiles).toEqual([spare]);
  });
});
