import { NAMESPACE_REGEX } from "./constants.js";
import { createAddonManifests } from "./manifest.js";
import type { AddonProjectMeta } from "./types.js";
import { VirtualFileSystem } from "./vfs.js";

export function createEmptyAddonProject(meta: AddonProjectMeta): VirtualFileSystem {
  if (!NAMESPACE_REGEX.test(meta.namespace)) {
    throw new Error(
      `Invalid namespace "${meta.namespace}". Use lowercase letters, digits, underscores (2-32 chars, starting with a letter).`,
    );
  }

  const vfs = new VirtualFileSystem();
  const { bpManifest, rpManifest } = createAddonManifests(meta);

  vfs.writeJson("BP/manifest.json", bpManifest);
  vfs.writeJson("RP/manifest.json", rpManifest);

  vfs.writeJson("RP/textures/item_texture.json", {
    resource_pack_name: meta.namespace,
    texture_name: "atlas.items",
    texture_data: {},
  });

  vfs.writeJson("RP/textures/terrain_texture.json", {
    resource_pack_name: meta.namespace,
    texture_name: "atlas.terrain",
    padding: 8,
    num_mip_levels: 4,
    texture_data: {},
  });

  vfs.writeJson("RP/texts/languages.json", ["zh_CN", "en_US"]);
  vfs.writeText(
    "RP/texts/zh_CN.lang",
    `pack.name=${meta.name}\npack.description=${meta.description}\n`,
  );
  vfs.writeText(
    "RP/texts/en_US.lang",
    `pack.name=${meta.name}\npack.description=${meta.description}\n`,
  );

  return vfs;
}
