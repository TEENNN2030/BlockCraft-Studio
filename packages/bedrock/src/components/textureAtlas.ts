import { PLACEHOLDER_PNG_BASE64 } from "../constants.js";
import { base64ToBytes, type VirtualFileSystem } from "../vfs.js";

export const ITEM_TEXTURE_ATLAS_PATH = "RP/textures/item_texture.json";
export const TEXTURE_FILE_PATTERN = /^RP\/textures\/.+\.png$/i;
/** Largest PNG the built-in pixel editor can load or save. */
export const MAX_TEXTURE_DIMENSION = 512;

export interface AtlasEntry {
  textures: string | string[];
  [key: string]: unknown;
}

export interface ItemTextureAtlas {
  resource_pack_name?: string;
  texture_name?: string;
  texture_data: Record<string, AtlasEntry>;
  [key: string]: unknown;
}

/** Reads the icon key from either supported `minecraft:icon` component shape. */
export function extractIconKey(iconComponent: unknown): string | undefined {
  if (typeof iconComponent === "string") return iconComponent;
  if (
    iconComponent &&
    typeof iconComponent === "object" &&
    "textures" in iconComponent &&
    iconComponent.textures &&
    typeof iconComponent.textures === "object" &&
    "default" in iconComponent.textures &&
    typeof iconComponent.textures.default === "string"
  ) {
    return iconComponent.textures.default;
  }
  return undefined;
}

export function createItemTextureAtlas(namespace: string): ItemTextureAtlas {
  return {
    resource_pack_name: namespace,
    texture_name: "atlas.items",
    texture_data: {},
  };
}

export function readItemTextureAtlas(vfs: VirtualFileSystem): ItemTextureAtlas {
  let raw: unknown;
  try {
    raw = vfs.readJson<unknown>(ITEM_TEXTURE_ATLAS_PATH);
  } catch {
    raw = undefined;
  }
  const base = raw && typeof raw === "object" && !Array.isArray(raw)
    ? ({ ...(raw as Record<string, unknown>) } as ItemTextureAtlas)
    : createItemTextureAtlas("");
  if (!base.texture_data || typeof base.texture_data !== "object" || Array.isArray(base.texture_data)) {
    base.texture_data = {};
  }
  return base;
}

export function writeItemTextureAtlas(vfs: VirtualFileSystem, atlas: ItemTextureAtlas): void {
  vfs.writeJson(ITEM_TEXTURE_ATLAS_PATH, atlas);
}

export function atlasEntryTexturePaths(entry: AtlasEntry | undefined): string[] {
  if (!entry || entry.textures === undefined || entry.textures === null) return [];
  const values = Array.isArray(entry.textures) ? entry.textures : [entry.textures];
  return values.filter((value): value is string => typeof value === "string" && value.length > 0);
}

/** Converts an atlas `textures` value (e.g. `textures/items/ruby_sword`) into a VFS path. */
export function textureVfsPath(raw: string): string {
  let value = raw.trim().replace(/\\/g, "/");
  if (value.startsWith("RP/")) value = value.slice(3);
  value = value.replace(/^\/+/, "");
  if (!/\.png$/i.test(value)) value = `${value}.png`;
  return `RP/${value}`;
}

/** Converts a VFS texture path into the relative form stored in `item_texture.json`. */
export function textureRelativePath(vfsPath: string): string {
  return vfsPath
    .trim()
    .replace(/\\/g, "/")
    .replace(/^RP\//, "")
    .replace(/^\/+/, "")
    .replace(/\.png$/i, "");
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPngBase64(base64: string | undefined): boolean {
  if (!base64) return false;
  try {
    const bytes = base64ToBytes(base64);
    return bytes.length >= 24 && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
  } catch {
    return false;
  }
}

/** Reads PNG width/height from the IHDR chunk without decoding pixels. */
export function parsePngDimensions(base64: string | undefined): { width: number; height: number } | undefined {
  if (!base64) return undefined;
  try {
    const bytes = base64ToBytes(base64);
    if (bytes.length < 24 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
      return undefined;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width < 1 || height < 1) return undefined;
    return { width, height };
  } catch {
    return undefined;
  }
}

export function isPlaceholderPng(base64: string | undefined): boolean {
  return base64 === PLACEHOLDER_PNG_BASE64;
}
