import type { VirtualFileSystem } from "../vfs.js";
import {
  ITEM_TEXTURE_ATLAS_PATH,
  editableAtlas,
  extractIconKey,
  textureVfsPath,
} from "./textureAtlas.js";

// Only the flat item PNGs created by the studio are candidates. A negative
// lookup in the item list does not prove an arbitrary imported asset is unused.
export const managedTexture = /^RP\/textures\/items\/[a-z0-9_-]+\.png$/;

export function inspectTextureUsage(vfs: VirtualFileSystem, parsed?: ReadonlyMap<string, unknown>) {
  const references = new Set<string>();
  const protectedPaths = new Set<string>();
  let blocked = "";
  function scan(value: unknown) {
    if (typeof value === "string") {
      references.add(value);
      if (/textures[\\/]/i.test(value)) protectedPaths.add(textureVfsPath(value));
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        references.add(key);
        scan(child);
      }
    }
  }
  let path = ITEM_TEXTURE_ATLAS_PATH;
  try {
    editableAtlas(vfs);
    for (path of vfs.listFiles()) {
      if (path === ITEM_TEXTURE_ATLAS_PATH || /\.(png|lang|txt|md)$/i.test(path)) continue;
      if (
        !/^(?:(BP|RP)\/(manifest|texts\/languages)|BP\/(items|recipes)\/.+|RP\/textures\/terrain_texture)\.json$/.test(
          path,
        )
      ) {
        blocked = `项目含未支持的引用来源 ${path}`;
        break;
      }
      const doc = parsed ? parsed.get(path) : vfs.readJson<unknown>(path);
      if (!doc || typeof doc !== "object") throw new Error();
      if (path.startsWith("BP/items/")) {
        if (!("minecraft:item" in doc)) throw new Error();
        const item = doc["minecraft:item"] as { components?: Record<string, unknown> } | undefined;
        const icon = item?.components?.["minecraft:icon"];
        if (
          !item?.components ||
          typeof item.components !== "object" ||
          Array.isArray(item.components) ||
          (icon !== undefined && !extractIconKey(icon))
        )
          throw new Error();
      }
      scan(doc);
    }
  } catch {
    blocked = `无法可靠解析 ${path}`;
  }
  return { blocked, references, protectedPaths };
}
