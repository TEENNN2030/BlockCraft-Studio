import type { VirtualFileSystem } from "../vfs.js";
import { MAX_TEXTURE_DIMENSION, parsePngDimensions } from "./textureAtlas.js";
import { assignTextureToItem } from "./textureLibrary.js";

function assertPng(png: string): void {
  const dims = parsePngDimensions(png);
  if (!dims) throw new Error("不是有效的 PNG 图片数据。");
  if (dims.width > MAX_TEXTURE_DIMENSION || dims.height > MAX_TEXTURE_DIMENSION) {
    throw new Error(
      `贴图尺寸超出限制：${dims.width} × ${dims.height}，最大支持 ${MAX_TEXTURE_DIMENSION} × ${MAX_TEXTURE_DIMENSION}。`,
    );
  }
}

export function listTextures(vfs: VirtualFileSystem) {
  return vfs
    .listFiles("RP/textures/")
    .filter((path) => /\.png$/i.test(path) && vfs.getEntry(path)?.kind === "binary");
}

export function writeTexture(vfs: VirtualFileSystem, name: string, png: string, replace = false) {
  assertPng(png);
  const path = replace ? name : `RP/textures/items/${name}.png`;
  if (replace) {
    if (!path.startsWith("RP/textures/") || !/\.png$/i.test(path) || !vfs.has(path))
      throw new Error("请选择已有的 PNG 贴图。");
  } else {
    if (!/^[a-z0-9_-]+$/.test(name))
      throw new Error("贴图名只能包含小写字母、数字、下划线或短横线。");
    if (vfs.has(path)) throw new Error("已有同名贴图，请改名或选择已有贴图进行替换。");
  }
  vfs.writeBase64(path, png);
  return path;
}

/**
 * Binds an existing texture to an item through the item atlas. The previous atlas key is
 * removed only when no other item references it; its PNG file is kept for explicit cleanup.
 */
export function bindItemTexture(
  vfs: VirtualFileSystem,
  namespace: string,
  itemPath: string,
  texturePath: string,
) {
  return assignTextureToItem(vfs, { itemPath, texturePath, namespace });
}
