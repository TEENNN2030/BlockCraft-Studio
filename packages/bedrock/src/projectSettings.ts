import { NAMESPACE_REGEX } from "./constants.js";
import type { BedrockManifest, ManifestDependency } from "./manifest.js";
import { createEmptyAddonProject } from "./project.js";
import type { AddonProjectMeta } from "./types.js";
import type { VirtualFileSystem } from "./vfs.js";

export interface ProjectSettings extends AddonProjectMeta {
  version: [number, number, number];
  /** undefined preserves each pack's existing icon, null removes it. */
  icon?: string | null;
  dependencies?: Partial<Record<"BP" | "RP", ManifestDependency[]>>;
}

const packs = ["BP", "RP"] as const;

function localized(vfs: VirtualFileSystem, key: string) {
  for (const dir of ["RP", "BP"]) {
    for (const locale of ["zh_CN", "en_US"]) {
      const line = vfs
        .readText(dir + "/texts/" + locale + ".lang")
        ?.split(/\r?\n/)
        .find((line) => line.startsWith(key + "="));
      if (line)
        return line
          .slice(key.length + 1)
          .split("##")[0]
          ?.trim();
    }
  }
}

function detectNamespace(vfs: VirtualFileSystem) {
  const counts = new Map<string, number>();
  for (const path of vfs.listFiles("BP/")) {
    if (!path.endsWith(".json")) continue;
    const match = vfs.readText(path)?.match(/"identifier"\s*:\s*"([a-z][a-z0-9_]*):/);
    const ns = match?.[1];
    if (ns && ns !== "minecraft" && NAMESPACE_REGEX.test(ns))
      counts.set(ns, (counts.get(ns) ?? 0) + 1);
  }
  const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (common) return common;
  for (const path of ["RP/textures/item_texture.json", "RP/textures/terrain_texture.json"]) {
    const name = vfs.readText(path)?.match(/"resource_pack_name"\s*:\s*"([^"]+)"/)?.[1];
    if (name && name !== "minecraft" && NAMESPACE_REGEX.test(name)) return name;
  }
  const lang = vfs.readText("RP/texts/zh_CN.lang") ?? vfs.readText("RP/texts/en_US.lang");
  const ns = lang?.match(/^(?:item|tile|entity)\.([a-z][a-z0-9_]*):/m)?.[1];
  return ns && ns !== "minecraft" && NAMESPACE_REGEX.test(ns) ? ns : "addon";
}

export function readProjectSettings(vfs: VirtualFileSystem): ProjectSettings {
  const header = (
    vfs.readJson<BedrockManifest>("BP/manifest.json") ??
    vfs.readJson<BedrockManifest>("RP/manifest.json")
  )?.header;
  if (!header?.name || !Array.isArray(header.version) || header.version.length !== 3)
    throw new Error("请先修复 manifest.json 的包名和版本号。");
  const name =
    header.name === "pack.name" ? (localized(vfs, header.name) ?? header.name) : header.name;
  const description =
    header.description === "pack.description"
      ? (localized(vfs, header.description) ?? header.description)
      : (header.description ?? "");
  return {
    name: name.replace(/\s*\((BP|RP)\)$/i, ""),
    description,
    version: header.version,
    namespace: detectNamespace(vfs),
  };
}

export function completeSinglePack(vfs: VirtualFileSystem, settings: ProjectSettings) {
  const missing = vfs.has("BP/manifest.json") ? "RP" : "BP";
  const generated = createEmptyAddonProject(settings);
  for (const path of generated.listFiles(missing + "/")) {
    const content = generated.readText(path);
    if (content !== undefined && !vfs.has(path)) vfs.writeText(path, content);
  }
  const bp = vfs.readJson<BedrockManifest>("BP/manifest.json");
  const rp = vfs.readJson<BedrockManifest>("RP/manifest.json");
  if (!bp || !rp) throw new Error("缺少包清单。");
  const link = { uuid: rp.header.uuid, version: rp.header.version };
  bp.dependencies = missing === "BP" ? [link] : [...(bp.dependencies ?? []), link];
  vfs.writeJson("BP/manifest.json", bp);
}

export function setProjectIcon(vfs: VirtualFileSystem, icon: ProjectSettings["icon"]) {
  if (icon === undefined) return;
  for (const dir of packs) {
    if (icon) vfs.writeBase64(dir + "/pack_icon.png", icon);
    else vfs.delete(dir + "/pack_icon.png");
  }
}

function renameNamespace(vfs: VirtualFileSystem, from: string, to: string) {
  if (!NAMESPACE_REGEX.test(from)) throw new Error("原命名空间无效。");
  const prefix = new RegExp("(^|[^a-zA-Z0-9_])" + from + ":(?=[a-z0-9_])", "g");
  for (const path of vfs.listFiles()) {
    if (!/^(BP|RP)\/.*\.(json|lang|mcfunction)$/.test(path) || path.endsWith("/manifest.json"))
      continue;
    const original = vfs.readText(path);
    if (!original) continue;
    const updated = path.endsWith(".lang")
      ? original.replace(/^[^=\r\n]+(?==)/gm, (key) => key.replace(prefix, "$1" + to + ":"))
      : original.replace(prefix, "$1" + to + ":");
    if (updated !== original) vfs.writeText(path, updated);
  }
}

export function updateProjectSettings(
  vfs: VirtualFileSystem,
  previous: ProjectSettings,
  next: ProjectSettings,
  migrate: boolean,
) {
  if (!NAMESPACE_REGEX.test(next.namespace)) throw new Error("命名空间格式错误。");
  const changedVersion = previous.version.join(".") !== next.version.join(".");
  const manifests = packs.map((dir) => vfs.readJson<BedrockManifest>(dir + "/manifest.json"));
  for (const [index, dir] of packs.entries()) {
    const manifest = manifests[index];
    if (!manifest) throw new Error("缺少 " + dir + "/manifest.json");
    if (previous.name !== next.name && manifest.header.name !== "pack.name")
      manifest.header.name = next.name + " (" + dir + ")";
    if (
      previous.description !== next.description &&
      manifest.header.description !== "pack.description"
    )
      manifest.header.description = next.description;
    const dependencies = next.dependencies?.[dir];
    if (dependencies) {
      if (dependencies.length) manifest.dependencies = dependencies;
      else delete manifest.dependencies;
    }
    if (changedVersion) {
      manifest.header.version = next.version;
      for (const mod of manifest.modules) mod.version = next.version;
      for (const dep of manifest.dependencies ?? []) {
        if (dep.uuid && manifests.some((m) => m?.header.uuid === dep.uuid))
          dep.version = next.version;
      }
    }
    if (
      dependencies ||
      changedVersion ||
      previous.name !== next.name ||
      previous.description !== next.description
    )
      vfs.writeJson(dir + "/manifest.json", manifest);
    for (const locale of ["zh_CN", "en_US"]) {
      const path = dir + "/texts/" + locale + ".lang";
      const original = vfs.readText(path);
      if (
        original === undefined &&
        dir === "BP" &&
        manifest.header.name !== "pack.name" &&
        manifest.header.description !== "pack.description"
      )
        continue;
      let text = original ?? "";
      for (const field of ["name", "description"] as const) {
        if (previous[field] === next[field]) continue;
        const key = "pack." + field + "=";
        const line = key + next[field];
        const regex = new RegExp("^pack\\." + field + "=.*$", "m");
        text = regex.test(text)
          ? text.replace(regex, () => line)
          : text + (text && !text.endsWith("\n") ? "\n" : "") + line + "\n";
      }
      if (text !== (original ?? "")) vfs.writeText(path, text);
    }
  }
  if (previous.namespace !== next.namespace) {
    if (migrate) renameNamespace(vfs, previous.namespace, next.namespace);
    for (const path of ["RP/textures/item_texture.json", "RP/textures/terrain_texture.json"]) {
      const atlas = vfs.readJson<{ resource_pack_name?: string }>(path);
      if (atlas && atlas.resource_pack_name === previous.namespace) {
        atlas.resource_pack_name = next.namespace;
        vfs.writeJson(path, atlas);
      }
    }
  }
  setProjectIcon(vfs, next.icon);
}
