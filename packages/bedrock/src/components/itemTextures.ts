import type { VirtualFileSystem } from "../vfs.js";
import { parseItemDocument, setItemComponent } from "./itemEditor.js";

const atlasPath = "RP/textures/item_texture.json";
interface Atlas {
  texture_data: Record<string, { textures: string | string[] }>;
}

export function listTextures(vfs: VirtualFileSystem) {
  return vfs
    .listFiles("RP/textures/")
    .filter((path) => /\.png$/i.test(path) && vfs.getEntry(path)?.kind === "binary");
}

export function writeTexture(vfs: VirtualFileSystem, name: string, png: string, replace = false) {
  const path = replace ? name : "RP/textures/items/" + name + ".png";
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

export function bindItemTexture(
  vfs: VirtualFileSystem,
  namespace: string,
  itemPath: string,
  texturePath: string,
) {
  const parsed = parseItemDocument(vfs, itemPath);
  if (!parsed.ok) throw new Error(parsed.error);
  if (!listTextures(vfs).includes(texturePath)) throw new Error("找不到所选贴图。");
  const atlas = vfs.readJson<Atlas>(atlasPath) ?? {
    resource_pack_name: namespace,
    texture_name: "atlas.items",
    texture_data: {},
  };
  const relative = texturePath.slice(3).replace(/\.png$/, "");
  const entries: Atlas["texture_data"] = atlas.texture_data;
  let key = Object.keys(entries).find((k) => {
    const value = entries[k]?.textures;
    return typeof value === "string" && value.replace(/\.png$/, "") === relative;
  });
  if (!key) {
    const base =
      namespace +
      "_" +
      relative
        .split("/")
        .pop()
        ?.replace(/[^a-z0-9_]/gi, "_");
    key = base;
    let index = 2;
    while (key in entries) key = base + "_" + index++;
    entries[key] = { textures: relative };
    vfs.writeJson(atlasPath, atlas);
  }
  const icon = parsed.doc.components["minecraft:icon"];
  if (icon && typeof icon === "object" && "textures" in icon && typeof icon.textures === "object") {
    setItemComponent(vfs, itemPath, "minecraft:icon", {
      ...icon,
      textures: { ...icon.textures, default: key },
    });
  } else {
    setItemComponent(vfs, itemPath, "minecraft:icon", key);
  }
}
