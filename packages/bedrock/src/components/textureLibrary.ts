import { PLACEHOLDER_PNG_BASE64 } from "../constants.js";
import { type ProjectReferences, buildReferences } from "../references.js";
import type { VirtualFileSystem } from "../vfs.js";
import { parseItemDocument, setItemComponent } from "./itemEditor.js";
import {
  type AtlasEntry,
  ITEM_TEXTURE_ATLAS_PATH,
  MAX_TEXTURE_DIMENSION,
  atlasEntryTexturePaths,
  editableAtlas,
  extractIconKey,
  isPlaceholderPng,
  parsePngDimensions,
  readItemTextureAtlas,
  textureRelativePath,
  textureVfsPath,
  writeItemTextureAtlas,
} from "./textureAtlas.js";
import { inspectTextureUsage, managedTexture } from "./textureSafety.js";

export type TextureStatus = "real" | "placeholder" | "missing";

export interface TextureItemRef {
  path: string;
  identifier: string;
  iconKey?: string;
}

export interface TextureAsset {
  /** Stable library id: the VFS path, or `unregistered:<iconKey>` when no atlas entry exists. */
  id: string;
  /** Expected/actual PNG path. Undefined for icon keys missing from `item_texture.json`. */
  path?: string;
  fileName: string;
  status: TextureStatus;
  base64?: string;
  width?: number;
  height?: number;
  /** Atlas keys in `item_texture.json` pointing at this asset. */
  atlasKeys: string[];
  /** Item icon keys that are not registered in the atlas (only for `unregistered:` assets). */
  unregisteredIconKeys: string[];
  /** Items whose `minecraft:icon` resolves to this asset. */
  items: TextureItemRef[];
  itemCount: number;
  /** True when a non-item atlas (e.g. terrain_texture.json) also references this file. */
  otherAtlas: boolean;
  protection?: string;
}

export interface TextureBindingResult {
  itemPath: string;
  iconKey: string;
  texturePath: string;
  previousIconKey?: string;
  changed: boolean;
  /** Stale atlas keys removed because no item references them anymore. */
  removedAtlasKeys: string[];
  /** Previous PNG paths that no longer have any atlas reference (file is kept for explicit cleanup). */
  orphanedPaths: string[];
}

export interface TextureDeletionResult {
  path: string;
  removedAtlasKeys: string[];
}

export interface TextureCleanupPlan {
  blocked?: string;
  orphanAssets: TextureAsset[];
  staleAtlasKeys: Array<{ key: string; texturePath: string }>;
}

export interface TextureCleanupResult {
  removedFiles: string[];
  removedAtlasKeys: string[];
}

interface RawItemRef extends TextureItemRef {}

function simpleMapping(entry?: AtlasEntry) {
  return entry && Object.keys(entry).length === 1 && typeof entry.textures === "string";
}

function listTextureFiles(vfs: VirtualFileSystem): string[] {
  return vfs
    .listFiles("RP/textures/")
    .filter((path) => /\.png$/i.test(path) && vfs.getEntry(path)?.kind === "binary");
}

function collectItemRefs(index: ProjectReferences): RawItemRef[] {
  const refs: RawItemRef[] = [];
  for (const item of index.nodes.values()) {
    if (item.kind !== "item" || !item.path) continue;
    for (const link of item.outgoing) {
      const icon = index.nodes.get(link.to);
      if (icon?.kind === "icon")
        refs.push({ path: item.path, identifier: item.id, iconKey: icon.id });
    }
  }
  return refs;
}

/** PNG paths referenced by other atlas files (terrain, etc.) so cleanup never deletes them. */
function otherAtlasTexturePaths(vfs: VirtualFileSystem): Set<string> {
  const result = new Set<string>();
  for (const path of vfs.listFiles("RP/textures/")) {
    if (!path.endsWith(".json") || path === ITEM_TEXTURE_ATLAS_PATH) continue;
    let data: unknown;
    try {
      data = vfs.readJson<unknown>(path);
    } catch {
      continue;
    }
    if (!data || typeof data !== "object" || !("texture_data" in data)) continue;
    const textureData = (data as { texture_data?: unknown }).texture_data;
    if (!textureData || typeof textureData !== "object") continue;
    for (const entry of Object.values(textureData as Record<string, AtlasEntry>)) {
      for (const raw of atlasEntryTexturePaths(entry)) {
        result.add(textureVfsPath(raw));
      }
    }
  }
  return result;
}

function emptyAsset(
  id: string,
  fileName: string,
  status: TextureStatus,
  path?: string,
): TextureAsset {
  return {
    id,
    path,
    fileName,
    status,
    atlasKeys: [],
    unregisteredIconKeys: [],
    items: [],
    itemCount: 0,
    otherAtlas: false,
  };
}

function addItemRef(asset: TextureAsset, item: RawItemRef): void {
  if (asset.items.some((existing) => existing.path === item.path)) return;
  asset.items.push({ path: item.path, identifier: item.identifier, iconKey: item.iconKey });
}

const STATUS_ORDER: Record<TextureStatus, number> = { missing: 0, placeholder: 1, real: 2 };

/**
 * Builds the texture library: every PNG under `RP/textures/` plus every referenced-but-missing
 * texture, annotated with atlas keys and referencing items.
 */
export function listTextureAssets(
  vfs: VirtualFileSystem,
  index = buildReferences(vfs),
): TextureAsset[] {
  const atlas = readItemTextureAtlas(vfs);
  const items = collectItemRefs(index);
  const otherAtlasPaths = otherAtlasTexturePaths(vfs);
  const assets = new Map<string, TextureAsset>();

  function ensureFileAsset(path: string): TextureAsset {
    let asset = assets.get(path);
    if (asset) return asset;
    const entry = vfs.getEntry(path);
    if (entry?.kind === "binary") {
      const dims = parsePngDimensions(entry.base64);
      asset = {
        id: path,
        path,
        fileName: path.split("/").pop() ?? path,
        status: isPlaceholderPng(entry.base64) ? "placeholder" : "real",
        base64: entry.base64,
        width: dims?.width,
        height: dims?.height,
        atlasKeys: [],
        unregisteredIconKeys: [],
        items: [],
        itemCount: 0,
        otherAtlas: otherAtlasPaths.has(path),
      };
    } else {
      asset = emptyAsset(path, path.split("/").pop() ?? path, "missing", path);
    }
    assets.set(path, asset);
    return asset;
  }

  // 1. Atlas entries (existing files, placeholders, and missing files)
  for (const [key, entry] of Object.entries(atlas.texture_data)) {
    for (const path of atlasEntryTexturePaths(entry).map(textureVfsPath)) {
      const asset = ensureFileAsset(path);
      if (!asset.atlasKeys.includes(key)) asset.atlasKeys.push(key);
    }
  }

  // 2. PNG files that are not registered in the atlas yet (zero-reference uploads / drawings)
  for (const path of listTextureFiles(vfs)) {
    ensureFileAsset(path);
  }

  // 3. Items -> icon key -> atlas -> texture asset
  for (const item of items) {
    if (!item.iconKey) continue;
    const entry = atlas.texture_data[item.iconKey];
    if (entry) {
      for (const path of atlasEntryTexturePaths(entry).map(textureVfsPath)) {
        addItemRef(ensureFileAsset(path), item);
      }
    } else {
      const id = `unregistered:${item.iconKey}`;
      let asset = assets.get(id);
      if (!asset) {
        asset = emptyAsset(id, item.iconKey, "missing");
        asset.unregisteredIconKeys.push(item.iconKey);
        assets.set(id, asset);
      }
      addItemRef(asset, item);
    }
  }

  const list = Array.from(assets.values());
  const safety = index.textureSafety;
  for (const asset of list) {
    asset.itemCount = asset.items.length;
    if (!asset.path || asset.itemCount) continue;
    if (!managedTexture.test(asset.path)) asset.protection = "非工作台管理的物品贴图，已保护。";
    else if (safety.blocked) asset.protection = `${safety.blocked}，暂停删除。`;
    else if (
      safety.protectedPaths.has(asset.path) ||
      asset.atlasKeys.some(
        (key) => safety.references.has(key) || !simpleMapping(atlas.texture_data[key]),
      )
    )
      asset.protection = "可能存在其他引用或多图映射，已保护。";
  }
  list.sort((a, b) => {
    const rank = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (rank !== 0) return rank;
    return a.fileName.localeCompare(b.fileName);
  });
  return list;
}

export function getTextureAsset(vfs: VirtualFileSystem, assetId: string): TextureAsset | undefined {
  return listTextureAssets(vfs).find((asset) => asset.id === assetId);
}

/** Items whose icon resolves to the given texture path through the atlas. */
export function listItemsUsingTexture(
  vfs: VirtualFileSystem,
  texturePath: string,
): TextureItemRef[] {
  const asset = listTextureAssets(vfs).find((item) => item.path === texturePath);
  return asset?.items ?? [];
}

/** Suggests a VFS path for a missing asset (used when creating a replacement file). */
export function suggestMissingTexturePath(vfs: VirtualFileSystem, asset: TextureAsset): string {
  if (asset.path) return asset.path;
  const key = asset.unregisteredIconKeys[0] ?? asset.fileName;
  const base =
    key
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "texture";
  let candidate = `RP/textures/items/${base}.png`;
  let index = 2;
  while (vfs.has(candidate)) candidate = `RP/textures/items/${base}_${index++}.png`;
  return candidate;
}

function validatePng(png: string): { width: number; height: number } {
  const dims = parsePngDimensions(png);
  if (!dims) throw new Error("不是有效的 PNG 图片数据。");
  if (dims.width > MAX_TEXTURE_DIMENSION || dims.height > MAX_TEXTURE_DIMENSION) {
    throw new Error(
      `贴图尺寸超出限制：${dims.width} × ${dims.height}，最大支持 ${MAX_TEXTURE_DIMENSION} × ${MAX_TEXTURE_DIMENSION}。`,
    );
  }
  return dims;
}

function validateTexturePath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  if (
    !/^RP\/textures\/[\w./-]+\.png$/i.test(normalized) ||
    normalized.includes("..") ||
    normalized.includes("//")
  ) {
    throw new Error("贴图路径必须位于 RP/textures/ 目录下并以 .png 结尾。");
  }
  return normalized;
}

/** Writes a PNG file at an explicit path (creates or overwrites). Validates PNG data and size limit. */
export function writeTextureFile(vfs: VirtualFileSystem, path: string, png: string): string {
  const normalized = validateTexturePath(path);
  validatePng(png);
  vfs.writeBase64(normalized, png);
  return normalized;
}

/** Registers (or re-points) an atlas key to a texture file. */
export function registerAtlasEntryForKey(
  vfs: VirtualFileSystem,
  key: string,
  texturePath: string,
): string {
  const atlas = readItemTextureAtlas(vfs);
  const relative = textureRelativePath(texturePath);
  const existing = atlas.texture_data[key];
  const currentPaths = existing ? atlasEntryTexturePaths(existing).map(textureVfsPath) : [];
  if (!existing) {
    atlas.texture_data[key] = { textures: relative };
    writeItemTextureAtlas(vfs, atlas);
  } else if (!currentPaths.includes(texturePath)) {
    atlas.texture_data[key] = { ...existing, textures: relative };
    writeItemTextureAtlas(vfs, atlas);
  }
  return key;
}

function uniqueAtlasKey(atlas: { texture_data: Record<string, AtlasEntry> }, base: string): string {
  let key = base;
  let index = 2;
  while (key in atlas.texture_data) key = `${base}_${index++}`;
  return key;
}

/**
 * Binds an existing texture file to an item. Reuses an atlas key pointing at the file when one
 * exists; otherwise creates a unique key. The item's previous atlas key is removed only when no
 * other item references it; its PNG file is never deleted automatically.
 */
export function assignTextureToItem(
  vfs: VirtualFileSystem,
  input: { itemPath: string; texturePath: string; namespace: string },
): TextureBindingResult {
  const texturePath = textureVfsPath(input.texturePath);
  const entry = vfs.getEntry(texturePath);
  if (!entry || entry.kind !== "binary" || !/\.png$/i.test(texturePath)) {
    throw new Error("找不到所选贴图文件，请重新选择。");
  }
  const parsed = parseItemDocument(vfs, input.itemPath);
  if (!parsed.ok) throw new Error(parsed.error);
  const icon = parsed.doc.components["minecraft:icon"];
  const oldKey = extractIconKey(icon);
  const atlas = editableAtlas(vfs, input.namespace);
  const items = collectItemRefs(buildReferences(vfs));
  const oldEntry = oldKey ? atlas.texture_data[oldKey] : undefined;
  const oldPaths = oldEntry ? atlasEntryTexturePaths(oldEntry).map(textureVfsPath) : [];

  // Already bound to this exact texture: nothing to do.
  if (oldKey && oldEntry && oldPaths[0] === texturePath) {
    return {
      itemPath: input.itemPath,
      iconKey: oldKey,
      texturePath,
      previousIconKey: oldKey,
      changed: false,
      removedAtlasKeys: [],
      orphanedPaths: [],
    };
  }

  let atlasDirty = false;
  let newKey = Object.keys(atlas.texture_data).find((key) => {
    const paths = atlasEntryTexturePaths(atlas.texture_data[key]);
    return paths.length === 1 && paths[0] && textureVfsPath(paths[0]) === texturePath;
  });
  if (!newKey) {
    const baseName = (texturePath.split("/").pop() ?? "texture").replace(/\.png$/i, "");
    const sanitized = baseName.replace(/[^a-z0-9_]/gi, "_");
    newKey = uniqueAtlasKey(atlas, `${input.namespace}_${sanitized}`);
    atlas.texture_data[newKey] = { textures: textureRelativePath(texturePath) };
    atlasDirty = true;
  }

  if (icon && typeof icon === "object" && !Array.isArray(icon) && "textures" in icon) {
    const textures = (icon as { textures?: unknown }).textures;
    if (textures && typeof textures === "object" && !Array.isArray(textures)) {
      setItemComponent(vfs, input.itemPath, "minecraft:icon", {
        ...(icon as Record<string, unknown>),
        textures: { ...(textures as Record<string, unknown>), default: newKey },
      });
    } else {
      setItemComponent(vfs, input.itemPath, "minecraft:icon", newKey);
    }
  } else {
    setItemComponent(vfs, input.itemPath, "minecraft:icon", newKey);
  }

  const removedAtlasKeys: string[] = [];
  if (oldKey && oldKey !== newKey) {
    const stillUsed = items.some((item) => item.path !== input.itemPath && item.iconKey === oldKey);
    const safety = inspectTextureUsage(vfs);
    if (
      !stillUsed &&
      !safety.blocked &&
      !safety.references.has(oldKey) &&
      simpleMapping(oldEntry) &&
      oldKey in atlas.texture_data
    ) {
      delete atlas.texture_data[oldKey];
      removedAtlasKeys.push(oldKey);
      atlasDirty = true;
    }
  }
  if (atlasDirty) writeItemTextureAtlas(vfs, atlas);

  const orphanedPaths: string[] = [];
  for (const path of oldPaths) {
    if (path === texturePath) continue;
    const stillReferenced = Object.values(atlas.texture_data).some((candidate) =>
      atlasEntryTexturePaths(candidate).map(textureVfsPath).includes(path),
    );
    if (!stillReferenced && vfs.has(path)) orphanedPaths.push(path);
  }

  return {
    itemPath: input.itemPath,
    iconKey: newKey,
    texturePath,
    previousIconKey: oldKey,
    changed: true,
    removedAtlasKeys,
    orphanedPaths,
  };
}

/** Deletes a texture file that has zero item references, removing its atlas entries. */
export function deleteTextureAsset(vfs: VirtualFileSystem, assetId: string): TextureDeletionResult {
  const asset = getTextureAsset(vfs, assetId);
  if (!asset) throw new Error("找不到该贴图。");
  if (!asset.path) {
    throw new Error("该条目没有对应的 PNG 文件（图标未在 item_texture.json 中注册），无法删除。");
  }
  if (asset.items.length > 0) {
    throw new Error(
      `无法删除：仍有 ${asset.items.length} 件物品引用此贴图（${asset.items
        .map((item) => item.identifier)
        .join("、")}）。请先为这些物品更换贴图。`,
    );
  }
  if (asset.otherAtlas) {
    throw new Error("该贴图被其它 atlas（例如地形贴图）引用，无法在这里删除。");
  }
  if (asset.protection) throw new Error(asset.protection);
  const atlas = editableAtlas(vfs);
  const removedAtlasKeys: string[] = [];
  for (const key of Object.keys(atlas.texture_data)) {
    const paths = atlasEntryTexturePaths(atlas.texture_data[key]).map(textureVfsPath);
    if (paths.includes(asset.path)) {
      delete atlas.texture_data[key];
      removedAtlasKeys.push(key);
    }
  }
  if (removedAtlasKeys.length) writeItemTextureAtlas(vfs, atlas);
  vfs.delete(asset.path);
  return { path: asset.path, removedAtlasKeys };
}

/** Lists zero-reference PNG files and atlas keys not referenced by any item. */
export function planTextureCleanup(
  vfs: VirtualFileSystem,
  index = buildReferences(vfs),
): TextureCleanupPlan {
  const safety = index.textureSafety;
  if (safety.blocked) return { blocked: safety.blocked, orphanAssets: [], staleAtlasKeys: [] };
  const atlas = readItemTextureAtlas(vfs);
  const orphanAssets = listTextureAssets(vfs, index).filter(
    (asset) =>
      asset.status !== "missing" &&
      !!asset.path &&
      !asset.itemCount &&
      !asset.otherAtlas &&
      !asset.protection,
  );
  const candidates = new Set(orphanAssets.map((asset) => asset.path));
  const staleAtlasKeys: TextureCleanupPlan["staleAtlasKeys"] = [];
  for (const [key, entry] of Object.entries(atlas.texture_data)) {
    const [path] = atlasEntryTexturePaths(entry).map(textureVfsPath);
    if (!path || !simpleMapping(entry) || safety.references.has(key) || !managedTexture.test(path))
      continue;
    if (
      candidates.has(path) ||
      (!vfs.has(path) && !safety.protectedPaths.has(path) && !Array.isArray(entry.textures))
    ) {
      staleAtlasKeys.push({ key, texturePath: path });
    }
  }
  return { orphanAssets, staleAtlasKeys };
}

/** Removes stale atlas entries and zero-reference PNG files. Never touches referenced textures. */
export function cleanupUnusedTextures(vfs: VirtualFileSystem): TextureCleanupResult {
  const plan = planTextureCleanup(vfs);
  const atlas = readItemTextureAtlas(vfs);
  const removedAtlasKeys: string[] = [];
  for (const { key } of plan.staleAtlasKeys) {
    if (key in atlas.texture_data) {
      delete atlas.texture_data[key];
      removedAtlasKeys.push(key);
    }
  }
  if (removedAtlasKeys.length) writeItemTextureAtlas(vfs, atlas);

  const remainingAtlasPaths = new Set(
    Object.values(atlas.texture_data).flatMap((entry) =>
      atlasEntryTexturePaths(entry).map(textureVfsPath),
    ),
  );
  const removedFiles: string[] = [];
  for (const asset of plan.orphanAssets) {
    if (!asset.path) continue;
    if (remainingAtlasPaths.has(asset.path)) continue;
    if (vfs.delete(asset.path)) removedFiles.push(asset.path);
  }
  return { removedFiles, removedAtlasKeys };
}

/**
 * Repairs a missing texture asset: writes the uploaded PNG at the expected path and registers
 * any unregistered icon keys so the referencing items resolve again.
 */
export function fixMissingTexture(
  vfs: VirtualFileSystem,
  assetId: string,
  png: string,
): { path: string; registeredKeys: string[] } {
  const asset = getTextureAsset(vfs, assetId);
  if (!asset) throw new Error("找不到该贴图条目。");
  if (asset.status !== "missing") throw new Error("该贴图文件已存在，无需修复。");
  if (asset.unregisteredIconKeys.length) editableAtlas(vfs);
  const path = suggestMissingTexturePath(vfs, asset);
  writeTextureFile(vfs, path, png);
  const registeredKeys: string[] = [];
  for (const key of asset.unregisteredIconKeys) {
    registerAtlasEntryForKey(vfs, key, path);
    registeredKeys.push(key);
  }
  return { path, registeredKeys };
}

/** Removes the given PNG from the item atlas if no item references its keys anymore. */
export function pruneItemAtlasForPath(vfs: VirtualFileSystem, texturePath: string): string[] {
  const atlas = readItemTextureAtlas(vfs);
  const removed = planTextureCleanup(vfs)
    .staleAtlasKeys.filter((entry) => entry.texturePath === texturePath)
    .map((entry) => entry.key);
  for (const key of removed) delete atlas.texture_data[key];
  if (removed.length) writeItemTextureAtlas(vfs, atlas);
  return removed;
}
