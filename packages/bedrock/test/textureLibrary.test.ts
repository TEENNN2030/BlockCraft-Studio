import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  PLACEHOLDER_PNG_BASE64,
  addItemToVfs,
  assignTextureToItem,
  cleanupUnusedTextures,
  createEmptyAddonProject,
  deleteItemFile,
  deleteTextureAsset,
  fixMissingTexture,
  isPlaceholderPng,
  isPngBase64,
  listItemsUsingTexture,
  listTextureAssets,
  parsePngDimensions,
  planTextureCleanup,
  setItemComponent,
  textureRelativePath,
  textureVfsPath,
  validateProject,
  writeTexture,
  writeTextureFile,
} from "../src/index.js";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    const table = CRC_TABLE[(c ^ byte) & 0xff] ?? 0;
    c = table ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Builds a real RGBA PNG (all pixels the same color) for tests. */
function makePng(width: number, height: number, rgba: [number, number, number, number] = [220, 40, 60, 255]): string {
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 4;
      raw[offset] = rgba[0];
      raw[offset + 1] = rgba[1];
      raw[offset + 2] = rgba[2];
      raw[offset + 3] = rgba[3];
    }
  }
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = new Uint8Array(deflateSync(raw));
  const parts = [signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return Buffer.from(png).toString("base64");
}

function setup() {
  const vfs = createEmptyAddonProject({
    name: "Texture Pack",
    description: "texture library tests",
    namespace: "tex",
  });
  const alpha = addItemToVfs(vfs, {
    namespace: "tex",
    id: "alpha",
    displayNameZh: "阿尔法",
    category: "items",
    maxStackSize: 64,
  });
  const beta = addItemToVfs(vfs, {
    namespace: "tex",
    id: "beta",
    displayNameZh: "贝塔",
    category: "items",
    maxStackSize: 64,
  });
  return { vfs, alpha, beta };
}

function iconOf(vfs: ReturnType<typeof setup>["vfs"], itemPath: string): unknown {
  const text = vfs.readText(itemPath);
  if (!text) throw new Error(`missing item file ${itemPath}`);
  const raw = JSON.parse(text) as {
    "minecraft:item": { components: Record<string, unknown> };
  };
  return raw["minecraft:item"].components["minecraft:icon"];
}

function atlasOf(vfs: ReturnType<typeof setup>["vfs"]): Record<string, { textures: string | string[] }> {
  return vfs.readJson<{ texture_data: Record<string, { textures: string | string[] }> }>(
    "RP/textures/item_texture.json",
  )?.texture_data ?? {};
}

describe("texture helpers", () => {
  it("parses PNG dimensions and validates PNG data", () => {
    expect(parsePngDimensions(makePng(16, 16))).toEqual({ width: 16, height: 16 });
    expect(parsePngDimensions(makePng(7, 5))).toEqual({ width: 7, height: 5 });
    expect(parsePngDimensions(PLACEHOLDER_PNG_BASE64)).toEqual({ width: 1, height: 1 });
    expect(parsePngDimensions("not-a-png")).toBeUndefined();
    expect(isPngBase64(makePng(2, 2))).toBe(true);
    expect(isPngBase64("aGVsbG8=")).toBe(false);
    expect(isPlaceholderPng(PLACEHOLDER_PNG_BASE64)).toBe(true);
    expect(isPlaceholderPng(makePng(2, 2))).toBe(false);
  });

  it("normalizes atlas relative paths and VFS paths", () => {
    expect(textureVfsPath("textures/items/ruby_sword")).toBe("RP/textures/items/ruby_sword.png");
    expect(textureVfsPath("RP/textures/items/ruby_sword.png")).toBe("RP/textures/items/ruby_sword.png");
    expect(textureVfsPath("/textures/items/a.png")).toBe("RP/textures/items/a.png");
    expect(textureRelativePath("RP/textures/items/ruby_sword.png")).toBe("textures/items/ruby_sword");
  });

  it("writeTextureFile enforces PNG data, size limits and safe paths", () => {
    const { vfs } = setup();
    expect(writeTextureFile(vfs, "RP/textures/items/real.png", makePng(16, 16))).toBe(
      "RP/textures/items/real.png",
    );
    expect(() => writeTextureFile(vfs, "RP/textures/items/bad.png", "data")).toThrow(/PNG/);
    expect(() => writeTextureFile(vfs, "RP/textures/items/huge.png", makePng(513, 1))).toThrow(/512/);
    expect(() => writeTextureFile(vfs, "RP/pack_icon.png", makePng(2, 2))).toThrow(/RP\/textures/);
    expect(() => writeTextureFile(vfs, "RP/textures/../evil.png", makePng(2, 2))).toThrow(/RP\/textures\//);
  });

  it("writeTexture keeps the legacy upload rules and validates PNG data", () => {
    const { vfs } = setup();
    const png = makePng(16, 16);
    expect(writeTexture(vfs, "blue_gem", png)).toBe("RP/textures/items/blue_gem.png");
    expect(() => writeTexture(vfs, "blue_gem", png)).toThrow(/同名/);
    expect(() => writeTexture(vfs, "Bad Name", png)).toThrow(/贴图名/);
    expect(() => writeTexture(vfs, "RP/textures/items/missing.png", png, true)).toThrow(/已有的 PNG/);
    expect(writeTexture(vfs, "RP/textures/items/blue_gem.png", makePng(8, 8), true)).toBe(
      "RP/textures/items/blue_gem.png",
    );
    expect(parsePngDimensions(vfs.getEntry("RP/textures/items/blue_gem.png")?.kind === "binary" ? vfs.getEntry("RP/textures/items/blue_gem.png")?.base64 : undefined)).toEqual({ width: 8, height: 8 });
    expect(() => writeTexture(vfs, "bad_png", "not-png")).toThrow(/PNG/);
  });
});

describe("texture library states and references", () => {
  it("distinguishes real, placeholder and missing textures and resolves item references", () => {
    const { vfs, alpha, beta } = setup();
    writeTextureFile(vfs, "RP/textures/items/real.png", makePng(16, 16));

    let assets = listTextureAssets(vfs);
    const alphaAsset = assets.find((asset) => asset.path === "RP/textures/items/alpha.png");
    expect(alphaAsset).toMatchObject({
      status: "placeholder",
      width: 1,
      height: 1,
      atlasKeys: ["tex_alpha"],
      itemCount: 1,
    });
    expect(alphaAsset?.items[0]?.identifier).toBe("tex:alpha");
    const realAsset = assets.find((asset) => asset.path === "RP/textures/items/real.png");
    expect(realAsset).toMatchObject({ status: "real", width: 16, height: 16, itemCount: 0, atlasKeys: [] });

    // Missing file referenced by the atlas and an item
    vfs.delete("RP/textures/items/alpha.png");
    assets = listTextureAssets(vfs);
    const missing = assets.find((asset) => asset.id === "RP/textures/items/alpha.png");
    expect(missing).toMatchObject({ status: "missing", path: "RP/textures/items/alpha.png", itemCount: 1 });
    expect(missing?.atlasKeys).toEqual(["tex_alpha"]);
    expect(listItemsUsingTexture(vfs, "RP/textures/items/alpha.png").map((item) => item.identifier)).toEqual([
      "tex:alpha",
    ]);
    expect(validateProject(vfs).issues.some((issue) => issue.code === "MISSING_TEXTURE_FILE")).toBe(true);

    // Unregistered icon key used by an item
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_ghost");
    assets = listTextureAssets(vfs);
    const unregistered = assets.find((asset) => asset.id === "unregistered:tex_ghost");
    expect(unregistered).toMatchObject({
      status: "missing",
      path: undefined,
      fileName: "tex_ghost",
      unregisteredIconKeys: ["tex_ghost"],
      itemCount: 1,
    });
    expect(unregistered?.items[0]?.path).toBe(beta.itemPath);
    expect(validateProject(vfs).issues.some((issue) => issue.code === "MISSING_ICON_MAPPING")).toBe(true);

    // Object-shaped icon component resolves the same way
    setItemComponent(vfs, alpha.itemPath, "minecraft:icon", {
      textures: { default: "tex_alpha" },
    });
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", {
      textures: { default: "tex_alpha" },
    });
    assets = listTextureAssets(vfs);
    const shared = assets.find((asset) => asset.id === "RP/textures/items/alpha.png");
    expect(shared?.itemCount).toBe(2);
    expect(shared?.items.map((item) => item.identifier).sort()).toEqual(["tex:alpha", "tex:beta"]);
  });

  it("rebinds one item without touching another item sharing the same texture", () => {
    const { vfs, alpha, beta } = setup();
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_alpha");
    writeTextureFile(vfs, "RP/textures/items/gem.png", makePng(16, 16));

    const first = assignTextureToItem(vfs, {
      itemPath: alpha.itemPath,
      texturePath: "RP/textures/items/gem.png",
      namespace: "tex",
    });
    expect(first).toMatchObject({
      changed: true,
      iconKey: "tex_gem",
      previousIconKey: "tex_alpha",
      removedAtlasKeys: [],
      orphanedPaths: [],
    });
    expect(iconOf(vfs, alpha.itemPath)).toBe("tex_gem");
    expect(iconOf(vfs, beta.itemPath)).toBe("tex_alpha");
    let atlas = atlasOf(vfs);
    expect(atlas.tex_alpha?.textures).toBe("textures/items/alpha");
    expect(atlas.tex_gem?.textures).toBe("textures/items/gem");
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);

    // Rebinding the second item reuses the existing key and finally drops the stale atlas key
    const second = assignTextureToItem(vfs, {
      itemPath: beta.itemPath,
      texturePath: "RP/textures/items/gem.png",
      namespace: "tex",
    });
    expect(second).toMatchObject({
      changed: true,
      iconKey: "tex_gem",
      removedAtlasKeys: ["tex_alpha"],
      orphanedPaths: ["RP/textures/items/alpha.png"],
    });
    expect(iconOf(vfs, beta.itemPath)).toBe("tex_gem");
    atlas = atlasOf(vfs);
    expect(atlas.tex_alpha).toBeUndefined();
    // tex_beta (beta's original key) is now stale; tex_gem is the only used key
    expect(Object.keys(atlas).sort()).toEqual(["tex_beta", "tex_gem"]);
    // The old PNG is never deleted automatically; it becomes a zero-reference asset
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);
    const orphan = listTextureAssets(vfs).find((asset) => asset.id === "RP/textures/items/alpha.png");
    expect(orphan).toMatchObject({ status: "placeholder", itemCount: 0, atlasKeys: [] });

    // Already bound: no-op
    const again = assignTextureToItem(vfs, {
      itemPath: alpha.itemPath,
      texturePath: "RP/textures/items/gem.png",
      namespace: "tex",
    });
    expect(again.changed).toBe(false);
    expect(again.removedAtlasKeys).toEqual([]);

    // Explicit cleanup removes the orphan files and the stale key, keeping the referenced texture
    const result = cleanupUnusedTextures(vfs);
    expect(result.removedFiles.sort()).toEqual([
      "RP/textures/items/alpha.png",
      "RP/textures/items/beta.png",
    ]);
    expect(result.removedAtlasKeys).toEqual(["tex_beta"]);
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(false);
    expect(vfs.has("RP/textures/items/beta.png")).toBe(false);
    expect(vfs.has("RP/textures/items/gem.png")).toBe(true);
    expect(Object.keys(atlasOf(vfs))).toEqual(["tex_gem"]);
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("keeps the atlas entry while another item still uses it and blocks deleting referenced files", () => {
    const { vfs, alpha, beta } = setup();
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_alpha");
    writeTextureFile(vfs, "RP/textures/items/gem.png", makePng(16, 16));

    assignTextureToItem(vfs, {
      itemPath: alpha.itemPath,
      texturePath: "RP/textures/items/gem.png",
      namespace: "tex",
    });
    expect(atlasOf(vfs).tex_alpha?.textures).toBe("textures/items/alpha");
    expect(() => deleteTextureAsset(vfs, "RP/textures/items/alpha.png")).toThrow(/仍有 1 件物品引用/);
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);
    expect(atlasOf(vfs).tex_alpha).toBeDefined();
    expect(() => deleteTextureAsset(vfs, "RP/textures/items/gem.png")).toThrow(/仍有 1 件物品引用/);

    assignTextureToItem(vfs, {
      itemPath: beta.itemPath,
      texturePath: "RP/textures/items/gem.png",
      namespace: "tex",
    });
    const removed = deleteTextureAsset(vfs, "RP/textures/items/alpha.png");
    expect(removed).toEqual({ path: "RP/textures/items/alpha.png", removedAtlasKeys: [] });
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(false);
    const atlasAfter = atlasOf(vfs);
    expect(atlasAfter.tex_alpha).toBeUndefined();
    expect(atlasAfter.tex_gem).toEqual({ textures: "textures/items/gem" });
    // beta's original stale entry and file are left for explicit cleanup, never auto-deleted
    expect(atlasAfter.tex_beta).toEqual({ textures: "textures/items/beta" });
    expect(vfs.has("RP/textures/items/beta.png")).toBe(true);
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("cleans stale atlas keys and zero-reference PNGs only when explicitly requested", () => {
    const { vfs } = setup();
    writeTextureFile(vfs, "RP/textures/items/unbound.png", makePng(8, 8));
    writeTextureFile(vfs, "RP/textures/items/stale.png", makePng(8, 8));
    writeTextureFile(vfs, "RP/textures/items/extra.png", makePng(8, 8));
    const atlas = vfs.readJson<{ texture_data: Record<string, { textures: string }> }>(
      "RP/textures/item_texture.json",
    );
    if (!atlas) throw new Error("atlas missing");
    atlas.texture_data.tex_stale = { textures: "textures/items/stale" };
    atlas.texture_data.tex_extra = { textures: "textures/items/extra" };
    vfs.writeJson("RP/textures/item_texture.json", atlas);

    // Nothing is removed until cleanup runs
    const plan = planTextureCleanup(vfs);
    expect(plan.staleAtlasKeys.map((item) => item.key).sort()).toEqual(["tex_extra", "tex_stale"]);
    expect(plan.orphanAssets.map((asset) => asset.fileName).sort()).toEqual([
      "extra.png",
      "stale.png",
      "unbound.png",
    ]);
    expect(plan.orphanAssets.some((asset) => asset.fileName === "alpha.png")).toBe(false);
    expect(vfs.has("RP/textures/items/unbound.png")).toBe(true);
    expect(Object.keys(atlasOf(vfs))).toContain("tex_stale");

    const result = cleanupUnusedTextures(vfs);
    expect(result.removedAtlasKeys.sort()).toEqual(["tex_extra", "tex_stale"]);
    expect(result.removedFiles.sort()).toEqual([
      "RP/textures/items/extra.png",
      "RP/textures/items/stale.png",
      "RP/textures/items/unbound.png",
    ]);
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);
    // tex_beta is still used by item beta, so it must survive cleanup
    expect(Object.keys(atlasOf(vfs)).sort()).toEqual(["tex_alpha", "tex_beta"]);
    expect(vfs.has("RP/textures/items/beta.png")).toBe(true);
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("never deletes textures referenced by other atlases such as terrain_texture.json", () => {
    const { vfs } = setup();
    writeTextureFile(vfs, "RP/textures/blocks/stone.png", makePng(16, 16));
    vfs.writeJson("RP/textures/terrain_texture.json", {
      resource_pack_name: "tex",
      texture_name: "atlas.terrain",
      texture_data: { stone: { textures: "textures/blocks/stone" } },
    });
    const asset = listTextureAssets(vfs).find((item) => item.path === "RP/textures/blocks/stone.png");
    expect(asset).toMatchObject({ status: "real", otherAtlas: true, itemCount: 0 });
    expect(planTextureCleanup(vfs).orphanAssets.some((item) => item.path === "RP/textures/blocks/stone.png")).toBe(false);
    expect(() => deleteTextureAsset(vfs, "RP/textures/blocks/stone.png")).toThrow(/其它 atlas/);
    cleanupUnusedTextures(vfs);
    expect(vfs.has("RP/textures/blocks/stone.png")).toBe(true);
  });

  it("repairs missing textures and unregistered icon keys", () => {
    const { vfs, alpha, beta } = setup();
    vfs.delete("RP/textures/items/alpha.png");
    const fixed = fixMissingTexture(vfs, "RP/textures/items/alpha.png", makePng(16, 16));
    expect(fixed).toEqual({ path: "RP/textures/items/alpha.png", registeredKeys: [] });
    const alphaAsset = listTextureAssets(vfs).find((asset) => asset.id === "RP/textures/items/alpha.png");
    expect(alphaAsset).toMatchObject({ status: "real", width: 16, height: 16, itemCount: 1 });
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(iconOf(vfs, alpha.itemPath)).toBe("tex_alpha");

    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_ghost");
    const ghost = fixMissingTexture(vfs, "unregistered:tex_ghost", makePng(32, 32));
    expect(ghost).toEqual({ path: "RP/textures/items/tex_ghost.png", registeredKeys: ["tex_ghost"] });
    expect(atlasOf(vfs).tex_ghost?.textures).toBe("textures/items/tex_ghost");
    const ghostAsset = listTextureAssets(vfs).find((asset) => asset.id === "RP/textures/items/tex_ghost.png");
    expect(ghostAsset).toMatchObject({ status: "real", width: 32, height: 32, itemCount: 1 });
    expect(validateProject(vfs).issues.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("assigns a unique atlas key when two files share the same basename", () => {
    const { vfs, alpha, beta } = setup();
    writeTextureFile(vfs, "RP/textures/items/alpha.png", makePng(16, 16));
    writeTextureFile(vfs, "RP/textures/items/alt/alpha.png", makePng(16, 16));
    // Keep tex_alpha in use by beta so the key stays registered
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_alpha");
    // First binding uses the existing tex_alpha key (same path)
    const same = assignTextureToItem(vfs, {
      itemPath: alpha.itemPath,
      texturePath: "RP/textures/items/alpha.png",
      namespace: "tex",
    });
    expect(same.changed).toBe(false);
    expect(same.iconKey).toBe("tex_alpha");
    // Binding the other file with the same basename must not overwrite tex_alpha
    const other = assignTextureToItem(vfs, {
      itemPath: alpha.itemPath,
      texturePath: "RP/textures/items/alt/alpha.png",
      namespace: "tex",
    });
    expect(other.iconKey).toBe("tex_alpha_2");
    expect(atlasOf(vfs).tex_alpha?.textures).toBe("textures/items/alpha");
    expect(atlasOf(vfs).tex_alpha_2?.textures).toBe("textures/items/alt/alpha");
    expect(other.removedAtlasKeys).toEqual([]);
  });

  it("deleteItemFile removes the atlas key only when no other item uses it", () => {
    const { vfs, alpha, beta } = setup();
    setItemComponent(vfs, beta.itemPath, "minecraft:icon", "tex_alpha");
    expect(deleteItemFile(vfs, alpha.itemPath)).toBe(true);
    expect(atlasOf(vfs).tex_alpha?.textures).toBe("textures/items/alpha");
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);

    expect(deleteItemFile(vfs, beta.itemPath)).toBe(true);
    expect(atlasOf(vfs).tex_alpha).toBeUndefined();
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(true);
    expect(planTextureCleanup(vfs).orphanAssets.map((asset) => asset.fileName)).toContain("alpha.png");
    const cleaned = cleanupUnusedTextures(vfs);
    expect(cleaned.removedFiles).toContain("RP/textures/items/alpha.png");
    expect(vfs.has("RP/textures/items/alpha.png")).toBe(false);
  });

  it("rejects binding to a non-existent texture and deleting unknown assets", () => {
    const { vfs, alpha } = setup();
    expect(() =>
      assignTextureToItem(vfs, {
        itemPath: alpha.itemPath,
        texturePath: "RP/textures/items/nope.png",
        namespace: "tex",
      }),
    ).toThrow(/找不到所选贴图/);
    expect(() => deleteTextureAsset(vfs, "RP/textures/items/nope.png")).toThrow(/找不到该贴图/);
    expect(() => deleteTextureAsset(vfs, "unregistered:tex_ghost")).toThrow(/找不到该贴图/);
  });
});
