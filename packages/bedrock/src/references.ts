import {
  displayNameValue,
  itemNameKey,
  languageEntry,
  languageFile,
} from "./components/language.js";
import {
  ITEM_TEXTURE_ATLAS_PATH as atlasPath,
  textureValuePath,
  textureVfsPath,
} from "./components/textureAtlas.js";
import { inspectTextureUsage } from "./components/textureSafety.js";
import { recipeKinds } from "./recipes.js";
import { ReferenceEdits } from "./referenceEdits.js";
import type { ValidationIssue } from "./types.js";
import type { VirtualFileSystem } from "./vfs.js";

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
  /** Files indexed only partially, e.g. script literals or unknown resource types. */
  unchecked: string[];
  textureSafety: ReturnType<typeof inspectTextureUsage>;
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
const supportedRecipes = new Set<string>(Object.values(recipeKinds));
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
          pointer:
            pointer ??
            `/${Object.keys(obj(data.get(path))).find((k) => k.startsWith("minecraft:recipe_"))}/description/identifier`,
          severity: "error",
          code: "RECIPE_DUPLICATE_IDENTIFIER",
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
    if (languageFile.test(path)) {
      for (const line of (vfs.readText(path) ?? "").split(/\r?\n/)) {
        const entry = languageEntry(line);
        if (!entry) continue;
        const { key } = entry;
        const list = langs.get(key) ?? [];
        if (list.some((n) => n.path === path)) {
          issues.push({
            path,
            code: "DUPLICATE_LANGUAGE_KEY",
            severity: "warning",
            message: `语言键 ${key} 重复，请核对翻译。`,
          });
          continue;
        }
        list.push(add("language", key, path, key, entry.value.trim()));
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
      if (
        !root.texture_data ||
        typeof root.texture_data !== "object" ||
        Array.isArray(root.texture_data)
      ) {
        issues.push({
          path,
          severity: "error",
          code: "ATLAS_SCHEMA",
          pointer: "/texture_data",
          message: "物品图集缺少有效的 texture_data 对象。",
        });
      }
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
    if (
      kind === "recipe" &&
      (!supportedRecipes.has(type) ||
        Object.keys(root).filter((k) => k.startsWith("minecraft:recipe_")).length !== 1)
    )
      skipped.push(path);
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
    if (!textures.length || textures.some((v) => !textureValuePath(v))) {
      issues.push({
        path: atlasPath,
        pointer: `${node.pointer}/textures`,
        severity: "error",
        code: "ATLAS_ENTRY",
        message: `图标「${icon}」的贴图映射无效。需要路径、带 path 的对象或有效路径列表。`,
      });
    }
    textures.forEach((v, i) => {
      const rel = textureValuePath(v);
      if (rel)
        resolve(
          node,
          "texture",
          textureVfsPath(rel),
          "贴图文件",
          `${node.pointer}/textures${Array.isArray(value) ? `/${i}` : ""}${typeof v === "object" ? "/path" : ""}`,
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
      if (skipped.includes(path)) continue;
      for (const [type, raw] of Object.entries(root)) {
        if (!supportedRecipes.has(type)) continue;
        const body = obj(raw);
        const base = "/" + type + "/";
        if (type === recipeKinds.shaped) {
          for (const [symbol, v] of Object.entries(obj(body.key)))
            material(v, "合成材料", `${base}key/${escapeKey(symbol)}`);
        } else if (type === recipeKinds.shapeless)
          material(body.ingredients, "合成材料", `${base}ingredients`);
        else material(body.input, "熔炼原料", `${base}input`);
        const resultKey = type === recipeKinds.furnace ? "output" : "result";
        material(body[resultKey], "配方产物", base + resultKey);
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
    const text = displayNameValue(name);
    language(
      node,
      text || itemNameKey(node.id),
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
  for (const target of nodes.values()) {
    if (target.status !== "missing" || (target.kind !== "icon" && target.kind !== "texture"))
      continue;
    for (const link of target.incoming) {
      const source = nodes.get(link.from);
      if (!source?.path) continue;
      const icon = target.kind === "icon";
      issues.push({
        path: source.path,
        pointer: link.pointer,
        severity: icon || source.incoming.length ? "error" : "warning",
        code: icon ? "MISSING_ICON_MAPPING" : "MISSING_TEXTURE_FILE",
        message: icon
          ? `图标「${target.id}」未在物品图集中注册。`
          : `图标「${source.id}」引用的贴图 ${target.id} 不存在。`,
      });
    }
  }
  const unchecked = new Set(skipped);
  for (const path of paths) {
    if (/\.(js|ts|mcfunction|molang)$/i.test(path)) unchecked.add(path);
    if (!/\.json$/i.test(path)) continue;
    if (
      /^(?:(BP|RP)\/(manifest|texts\/languages)|BP\/(items|recipes)\/.+|RP\/textures\/item_texture)\.json$/.test(
        path,
      )
    )
      continue;
    if (path === "RP/textures/terrain_texture.json") {
      const entries = obj(data.get(path)).texture_data;
      if (
        entries &&
        typeof entries === "object" &&
        !Array.isArray(entries) &&
        Object.keys(entries).length === 0
      )
        continue;
    }
    unchecked.add(path);
  }
  return {
    nodes,
    byPath,
    issues,
    skipped,
    unchecked: [...unchecked],
    textureSafety: inspectTextureUsage(vfs, data),
  };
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
  const edits = new ReferenceEdits();
  for (const link of source.incoming) {
    if (!link.editable) continue;
    const path = index.nodes.get(link.from)?.path;
    if (!path) throw new Error("引用已变化，请重新选择。");
    edits.add(path, link.pointer, source.id, target.id);
  }
  edits.apply(vfs);
}
