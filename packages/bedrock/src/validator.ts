import AjvModule from "ajv";
import { IDENTIFIER_REGEX } from "./constants.js";
import { buildReferences } from "./references.js";
import type { ValidationIssue, ValidationResult } from "./types.js";
import { validateItemComponents } from "./validation/componentRules.js";
import { validateRecipes } from "./validation/recipeRules.js";
import type { VirtualFileSystem } from "./vfs.js";

// Handle ESM/CJS interop for Ajv cleanly under NodeNext/Bundler
const AjvCtor = (AjvModule as unknown as { default?: typeof AjvModule }).default ?? AjvModule;
const ajv = new AjvCtor({ allErrors: true, strict: false });

const UUID_PATTERN =
  "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

const manifestSchema = {
  type: "object",
  required: ["format_version", "header", "modules"],
  properties: {
    format_version: { const: 2 },
    dependencies: {
      type: "array",
      items: {
        type: "object",
        required: ["version"],
        oneOf: [{ required: ["uuid"] }, { required: ["module_name"] }],
        properties: {
          uuid: { type: "string", pattern: UUID_PATTERN },
          module_name: { type: "string", minLength: 1 },
          version: {
            anyOf: [
              { type: "string", minLength: 1 },
              { type: "array", minItems: 3, maxItems: 3, items: { type: "integer", minimum: 0 } },
            ],
          },
        },
      },
    },
    header: {
      type: "object",
      required: ["name", "description", "uuid", "version", "min_engine_version"],
      properties: {
        name: { type: "string", minLength: 1 },
        description: { type: "string" },
        uuid: { type: "string", pattern: UUID_PATTERN },
        version: {
          type: "array",
          items: { type: "integer", minimum: 0 },
          minItems: 3,
          maxItems: 3,
        },
        min_engine_version: {
          type: "array",
          items: { type: "integer", minimum: 0 },
          minItems: 3,
          maxItems: 3,
        },
      },
    },
    modules: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        required: ["type", "uuid", "version"],
        properties: {
          type: { enum: ["data", "resources", "script"] },
          uuid: { type: "string", pattern: UUID_PATTERN },
          version: {
            type: "array",
            items: { type: "integer", minimum: 0 },
            minItems: 3,
            maxItems: 3,
          },
        },
      },
    },
  },
};

const itemSchema = {
  type: "object",
  required: ["format_version", "minecraft:item"],
  properties: {
    format_version: { type: "string", minLength: 1 },
    "minecraft:item": {
      type: "object",
      required: ["description", "components"],
      properties: {
        description: {
          type: "object",
          required: ["identifier"],
          properties: {
            identifier: { type: "string", pattern: IDENTIFIER_REGEX.source },
          },
        },
        components: {
          type: "object",
        },
      },
    },
  },
};

const validateManifestSchema = ajv.compile(manifestSchema);
const validateItemSchema = ajv.compile(itemSchema);

export function validateProject(vfs: VirtualFileSystem, namespace?: string): ValidationResult {
  return analyzeProject(vfs, namespace).validation;
}
export function analyzeProject(vfs: VirtualFileSystem, namespace?: string) {
  const issues: ValidationIssue[] = [];
  const parsedJson = new Map<string, unknown>();

  // 1. JSON syntax validation for every .json file
  for (const path of vfs.listFiles()) {
    if (!path.endsWith(".json")) continue;
    const raw = vfs.readText(path);
    if (raw === undefined) continue;
    try {
      parsedJson.set(path, JSON.parse(raw));
    } catch (err) {
      issues.push({
        severity: "error",
        code: "JSON_SYNTAX",
        title: "JSON 语法错误",
        suggestion: "请检查括号、引号与逗号。",
        path,
        message: `JSON 语法错误：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // 2. Manifest presence & schema validation
  for (const manifestPath of ["BP/manifest.json", "RP/manifest.json"]) {
    if (!vfs.has(manifestPath)) {
      issues.push({
        severity: "error",
        code: "MISSING_MANIFEST",
        title: "缺少包清单",
        path: manifestPath,
        message: "缺少包清单，无法定位到文件。请补齐后重新导入。",
      });
      continue;
    }
    const data = parsedJson.get(manifestPath);
    if (parsedJson.has(manifestPath) && !validateManifestSchema(data)) {
      for (const err of validateManifestSchema.errors ?? []) {
        issues.push({
          severity: "error",
          code: "MANIFEST_SCHEMA",
          pointer: err.instancePath,
          path: manifestPath,
          message: `${err.instancePath || "/"} ${err.message ?? "schema violation"}`,
        });
      }
    }
  }

  // 3. Cross-file check: BP dependency matches RP header UUID
  const bpManifest = parsedJson.get("BP/manifest.json") as
    | {
        dependencies?: Array<{ uuid?: string; version?: number[] }>;
      }
    | undefined;
  const rpManifest = parsedJson.get("RP/manifest.json") as
    | {
        header?: { uuid?: string; version?: number[] };
      }
    | undefined;

  if (bpManifest && rpManifest?.header?.uuid) {
    const rpUuid = rpManifest.header.uuid;
    const dependencies = Array.isArray(bpManifest.dependencies) ? bpManifest.dependencies : [];
    const index = dependencies.findIndex((dep) => dep?.uuid === rpUuid);
    const linked = dependencies[index];
    if (!linked) {
      issues.push({
        severity: "warning",
        code: "BP_RP_UNLINKED",
        path: "BP/manifest.json",
        pointer: "/dependencies",
        message: "行为包未关联当前资源包。可在项目设置中添加依赖。",
      });
    } else if (
      Array.isArray(linked.version) &&
      Array.isArray(rpManifest.header.version) &&
      linked.version.join(".") !== rpManifest.header.version.join(".")
    ) {
      issues.push({
        severity: "warning",
        code: "BP_RP_VERSION",
        path: "BP/manifest.json",
        pointer: `/dependencies/${index}/version`,
        message: "行为包引用的资源包版本与当前资源包不一致。可在项目设置中同步版本。",
      });
    }
  }

  // Validate components; all graph edges (including atlas links) are resolved once below.
  const seenIdentifiers = new Map<string, string>();
  for (const path of vfs.listFiles("BP/items/")) {
    if (!path.endsWith(".json")) continue;
    const data = parsedJson.get(path);
    if (!parsedJson.has(path)) continue;

    if (!validateItemSchema(data)) {
      for (const err of validateItemSchema.errors ?? []) {
        issues.push({
          severity: "error",
          code: "ITEM_SCHEMA",
          pointer: err.instancePath,
          path,
          message: `${err.instancePath || "/"} ${err.message ?? "schema violation"}`,
        });
      }
      continue;
    }

    const itemBody = (
      data as {
        "minecraft:item": {
          description: { identifier: string };
          components: Record<string, unknown>;
        };
      }
    )["minecraft:item"];
    const identifier = itemBody.description.identifier;

    const existingPath = seenIdentifiers.get(identifier);
    if (existingPath) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_IDENTIFIER",
        path,
        pointer: "/minecraft:item/description/identifier",
        message: `物品标识符「${identifier}」已在 ${existingPath} 中使用。`,
      });
    } else {
      seenIdentifiers.set(identifier, path);
    }

    issues.push(...validateItemComponents(itemBody.components, { path, identifier }));
  }
  issues.push(...validateRecipes(vfs, { parsedJson }));
  const references = buildReferences(vfs, namespace, parsedJson);
  issues.push(...references.issues);
  const unchecked = new Set(references.unchecked);
  for (const issue of issues) {
    if (issue.severity === "info" || issue.code === "COMPONENT_UNKNOWN_NAMESPACE")
      unchecked.add(issue.path);
  }
  const counts = { error: 0, warning: 0, info: 0 };
  for (const issue of issues) counts[issue.severity]++;
  return {
    references,
    validation: { valid: counts.error === 0, issues, counts, unchecked: Array.from(unchecked) },
  };
}
