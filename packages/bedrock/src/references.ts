import type { VirtualFileSystem } from "./vfs.js";
import type { ValidationIssue } from "./types.js";

export type ResourceKind =
  | "item"
  | "recipe"
  | "icon"
  | "texture"
  | "language"
  | "block"
  | "entity"
  | "file";
type Status = "local" | "missing" | "external" | "vanilla" | "duplicate";
export interface Resource {
  key: string;
  kind: ResourceKind;
  id: string;
  path?: string;
  label?: string;
  pointer?: string;
  status: Status;
  incoming: Link[];
  outgoing: Link[];
}
export interface Link {
  from: string;
  to: string;
  role: string;
  pointer: string;
  // Only structured item references may be rewritten.
  editable?: boolean;
}
export interface ProjectReferences {
  nodes: Map<string, Resource>;
  byPath: Map<string, Resource[]>;
  issues: ValidationIssue[];
  skipped: string[];
}
type Obj = Record<string, unknown>;
function obj(v: unknown): Obj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}
function str(v: unknown) {
  return typeof v === "string" ? v : "";
}
function escapeKey(key: string) {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}
const atlasPath = "RP/textures/item_texture.json";
export function buildReferences(
  vfs: VirtualFileSystem,
  namespace?: string,
  parsed?: Map<string, unknown>,
): ProjectReferences {
  const nodes = new Map<string, Resource>();
  const byPath = new Map<string, Resource[]>();
  const definitions = new Map<string, Resource[]>();
  const issues: ValidationIssue[] = [];
  const skipped: string[] = [];
  const data = parsed ?? new Map<string, unknown>();
  const paths = vfs.listFiles();
  const namespaces = new Set<string>(namespace ? [namespace] : []);
  function add(
    kind: ResourceKind,
    id: string,
    path?: string,
    pointer?: string,
    label?: string,
    status: Status = "local",
  ) {
    const key = path ? path + (pointer ? "#" + pointer : "") : "?" + kind + ":" + id;
    const resource: Resource = {
      key,
      kind,
      id,
      path,
      pointer,
      label,
      status,
      incoming: [],
      outgoing: [],
    };
    nodes.set(key, resource);
    if (path) {
      const list = byPath.get(path) ?? [];
      list.push(resource);
      byPath.set(path, list);
    }
    const lookup = kind + ":" + id;
    const existing = definitions.get(lookup) ?? [];
    if (existing.length && ["item", "recipe", "block", "entity"].includes(kind)) {
      for (const r of existing) r.status = "duplicate";
      resource.status = "duplicate";
      if (kind === "recipe" && path)
        issues.push({
          path,
          pointer,
          severity: "error",
          code: "DUPLICATE_RECIPE",
          message: "配方 ID「" + id + "」已在 " + existing[0]?.path + " 使用。",
        });
    }
    existing.push(resource);
    definitions.set(lookup, existing);
    return resource;
  }
  const atlas = new Map<string, Resource>();
  const langs = new Map<string, Resource[]>();
  for (const path of paths) {
    if (/^RP\/textures\/.+\.png$/i.test(path)) add("texture", path, path);
    if (/^RP\/texts\/.+\.lang$/i.test(path)) {
      for (const line of (vfs.readText(path) ?? "").split(/\r?\n/)) {
        const match = line.match(/^\s*([^#=\s]+)\s*=(.*)$/);
        if (!match) continue;
        const key = match[1]!;
        const list = langs.get(key) ?? [];
        if (list.some((n) => n.path === path)) continue;
        list.push(add("language", key, path, key, match[2]?.split("##")[0]?.trim()));
        langs.set(key, list);
      }
    }
    if (!path.endsWith(".json")) continue;
    if (!parsed) {
      try {
        data.set(path, JSON.parse(vfs.readText(path) ?? ""));
      } catch {
        skipped.push(path);
        continue;
      }
    } else if (!data.has(path)) {
      skipped.push(path);
      continue;
    }
    const root = obj(data.get(path));
    if (path === atlasPath) {
      const ns = str(root.resource_pack_name);
      if (ns) namespaces.add(ns);
      for (const icon of Object.keys(obj(root.texture_data)))
        atlas.set(icon, add("icon", icon, path, "/texture_data/" + escapeKey(icon)));
    }
    const kind = path.startsWith("BP/items/")
      ? "item"
      : path.startsWith("BP/blocks/")
        ? "block"
        : path.startsWith("BP/entities/")
          ? "entity"
          : path.startsWith("BP/recipes/")
            ? "recipe"
            : null;
    if (!kind) continue;
    const type =
      kind === "recipe"
        ? Object.keys(root).find((k) => k.startsWith("minecraft:recipe_"))
        : "minecraft:" + kind;
    const id = type && str(obj(obj(root[type]).description).identifier);
    if (!id || !type) {
      skipped.push(path);
      continue;
    }
    const node = add(kind, id, path);
    node.pointer = "/" + type + "/description/identifier";
    namespaces.add(id.split(":")[0]!);
  }
  function connect(from: Resource, to: Resource, role: string, pointer: string, editable = false) {
    const link = { from: from.key, to: to.key, role, pointer, editable };
    from.outgoing.push(link);
    to.incoming.push(link);
  }
  function resolve(
    from: Resource,
    kind: ResourceKind,
    id: string,
    role: string,
    pointer: string,
    editable = false,
  ) {
    if (!id) return;
    const ns = id.split(":")[0]!;
    const named = kind === "item" || kind === "block" || kind === "entity";
    let matches = definitions.get(kind + ":" + id);
    if (!matches && kind === "item") matches = definitions.get("block:" + id);
    if (!matches) {
      const status = !named
        ? "missing"
        : ns === "minecraft" || !id.includes(":")
          ? "vanilla"
          : namespaces.has(ns)
            ? "missing"
            : "external";
      matches = [add(kind, id, undefined, undefined, undefined, status)];
    }
    for (const target of matches) {
      connect(
        from,
        target,
        role,
        pointer,
        editable && target.kind === "item" && target.status !== "duplicate",
      );
      if (
        (target.status === "missing" || target.status === "external") &&
        from.path &&
        kind !== "icon" &&
        kind !== "texture"
      ) {
        const external = target.status === "external";
        issues.push({
          path: from.path,
          pointer,
          severity: external || kind === "language" ? "warning" : "error",
          code: external ? "EXTERNAL_REFERENCE" : "MISSING_" + kind.toUpperCase() + "_REFERENCE",
          message:
            role +
            "「" +
            id +
            "」" +
            (external ? "未在项目中找到，请核对外部依赖。" : "缺少对应定义。"),
        });
      }
    }
  }
  function language(node: Resource, id: string, pointer: string) {
    if (!id) return;
    if (!langs.has(id) && !/^(item|tile|entity)\..+\.name$/.test(id)) return;
    resolve(node, "language", id, "名称翻译", pointer);
    const values = langs.get(id);
    node.label = (values?.find((r) => r.path?.endsWith("/zh_CN.lang")) ?? values?.[0])?.label;
  }
  for (const [icon, node] of atlas) {
    const value = obj(obj(obj(data.get(atlasPath)).texture_data)[icon]).textures;
    const textures = Array.isArray(value) ? value : [value];
    textures.forEach((v, i) => {
      const rel = str(v) || str(obj(v).path);
      if (rel)
        resolve(
          node,
          "texture",
          "RP/" + rel + (/\.png$/i.test(rel) ? "" : ".png"),
          "贴图文件",
          node.pointer + "/textures" + (Array.isArray(value) ? "/" + i : ""),
        );
    });
  }
  for (const path of paths) {
    const node = byPath.get(path)?.[0];
    if (!node) continue;
    const root = obj(data.get(path));
    function material(v: unknown, role: string, pointer: string) {
      if (Array.isArray(v)) {
        v.forEach((entry, i) => material(entry, role, pointer + "/" + i));
        return;
      }
      const id = str(v) || str(obj(v).item);
      if (id)
        resolve(node!, "item", id, role, pointer + (typeof v === "string" ? "" : "/item"), true);
    }
    if (node.kind === "recipe") {
      for (const [type, raw] of Object.entries(root)) {
        if (!type.startsWith("minecraft:recipe_")) continue;
        const body = obj(raw);
        const base = "/" + type + "/";
        for (const [symbol, v] of Object.entries(obj(body.key)))
          material(v, "合成材料", base + "key/" + escapeKey(symbol));
        for (const key of ["ingredients", "input", "addition", "base", "template", "reagent"])
          material(body[key], type.endsWith("furnace") ? "熔炼原料" : "合成材料", base + key);
        for (const key of ["result", "output"]) material(body[key], "配方产物", base + key);
        material(body.unlock, "解锁条件", base + "unlock");
      }
    }
    if (node.kind !== "item") continue;
    const components = obj(obj(root["minecraft:item"]).components);
    const base = "/minecraft:item/components/minecraft:";
    const icon = components["minecraft:icon"];
    const icons = typeof icon === "string" ? { default: icon } : obj(obj(icon).textures);
    for (const [slot, key] of Object.entries(icons)) {
      resolve(
        node,
        "icon",
        str(key),
        slot === "default" ? "物品图标" : "图标 · " + slot,
        base + "icon" + (typeof icon === "string" ? "" : "/textures/" + escapeKey(slot)),
      );
    }
    const name = components["minecraft:display_name"];
    const text = str(name) || str(obj(name).value);
    language(
      node,
      text || "item." + node.id + ".name",
      base + "display_name" + (typeof name === "string" ? "" : "/value"),
    );
    if (text && !node.label && !langs.has(text)) node.label = text;
    const repairs = obj(components["minecraft:repairable"]).repair_items;
    if (Array.isArray(repairs))
      repairs.forEach((r, i) =>
        material(obj(r).items, "修复材料", base + "repairable/repair_items/" + i + "/items"),
      );
    material(obj(components["minecraft:shooter"]).ammunition, "弹药", base + "shooter/ammunition");
    material(
      obj(components["minecraft:food"]).using_converts_to,
      "食用转化",
      base + "food/using_converts_to",
    );
    resolve(
      node,
      "entity",
      str(obj(components["minecraft:entity_placer"]).entity),
      "放置实体",
      base + "entity_placer/entity",
    );
    resolve(
      node,
      "entity",
      str(obj(components["minecraft:projectile"]).projectile_entity),
      "弹射物",
      base + "projectile/projectile_entity",
    );
    function block(v: unknown, pointer: string, role: string) {
      resolve(
        node!,
        "block",
        str(v) || str(obj(v).name),
        role,
        pointer + (typeof v === "string" ? "" : "/name"),
      );
    }
    block(obj(components["minecraft:block_placer"]).block, base + "block_placer/block", "放置方块");
    for (const kind of ["entity_placer", "block_placer"])
      for (const key of ["use_on", "dispense_on"]) {
        const values = obj(components["minecraft:" + kind])[key];
        if (Array.isArray(values))
          values.forEach((v, i) => block(v, base + kind + "/" + key + "/" + i, "放置条件"));
      }
    const speeds = obj(components["minecraft:digger"]).destroy_speeds;
    if (Array.isArray(speeds))
      speeds.forEach((v, i) =>
        block(obj(v).block, base + "digger/destroy_speeds/" + i + "/block", "挖掘目标"),
      );
  }
  // Track literal uses outside structured fields without treating arbitrary strings as missing IDs.
  const literals = new Map<string, Resource[]>();
  function index(value: string, node: Resource) {
    const entries = literals.get(value) ?? [];
    entries.push(node);
    literals.set(value, entries);
  }
  for (const node of nodes.values()) {
    if (["item", "entity", "block", "language", "icon"].includes(node.kind) && node.path)
      index(node.id, node);
    if (node.kind === "texture" && node.path) {
      index(node.id.slice(3), node);
      index(node.id.slice(3, -4), node);
    }
  }
  for (const path of paths) {
    if (path === atlasPath) continue;
    const code = /\.(js|ts|mcfunction|molang)$/i.test(path);
    if (!code && !data.has(path)) continue;
    let source = byPath.get(path)?.[0];
    const claimed = new Set(source?.outgoing.map((l) => l.pointer));
    function literal(value: string, pointer: string) {
      if (
        claimed.has(pointer) ||
        source?.pointer === pointer ||
        pointer.endsWith("/description/identifier")
      )
        return;
      const targets = literals.get(value);
      if (!targets) return;
      for (const target of targets) {
        if (target.path === path || (target.kind === "icon" && !pointer.includes("texture")))
          continue;
        if (pointer.includes("/description/") && target.kind === "item") continue;
        source ??= add("file", path, path);
        connect(source, target, code ? "脚本文本" : "其他字段", pointer);
      }
    }
    function scan(v: unknown, pointer: string) {
      if (typeof v === "string") literal(v, pointer);
      else if (v && typeof v === "object")
        for (const [k, entry] of Object.entries(v)) scan(entry, pointer + "/" + escapeKey(k));
    }
    if (code) {
      const text = vfs.readText(path) ?? "";
      for (const match of text.matchAll(/[a-z0-9_.-]+:[a-z0-9_.\/-]+|textures\/[a-z0-9_.\/-]+/gi))
        literal(match[0], "@" + match.index);
    } else scan(data.get(path), "");
  }
  return { nodes, byPath, issues, skipped };
}

export function textureUsers(index: ProjectReferences, texture: Resource) {
  const sources = new Set<string>();
  for (const link of texture.incoming) {
    const source = index.nodes.get(link.from)!;
    if (source.kind === "icon") {
      for (const usage of source.incoming)
        if (index.nodes.get(usage.from)?.kind === "item") sources.add(usage.from);
    } else if (source.kind === "item") sources.add(source.key);
  }
  return sources;
}

export function replaceItemReferences(
  vfs: VirtualFileSystem,
  index: ProjectReferences,
  source: Resource,
  target: Resource,
) {
  if (
    source.kind !== "item" ||
    target.kind !== "item" ||
    target.status !== "local" ||
    target.id === source.id
  )
    throw new Error("请选择另一件项目物品。");
  const files = new Map<string, Obj>();
  for (const link of source.incoming) {
    if (!link.editable) continue;
    const path = index.nodes.get(link.from)!.path!;
    let file = files.get(path);
    if (!file) {
      file = vfs.readJson<Obj>(path)!;
      files.set(path, file);
    }
    const segments = link.pointer
      .slice(1)
      .split("/")
      .map((k) => k.replace(/~1/g, "/").replace(/~0/g, "~"));
    const key = segments.pop()!;
    const parent = segments.reduce((v, k) => v[k] as Obj, file);
    if (parent[key] !== source.id) throw new Error("引用已变化，请重新选择。");
    parent[key] = target.id;
  }
  for (const [path, file] of files) vfs.writeJson(path, file);
}
