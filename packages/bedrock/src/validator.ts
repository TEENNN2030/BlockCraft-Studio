import AjvModule from "ajv";
import { IDENTIFIER_REGEX } from "./constants.js";
import type { ValidationIssue, ValidationResult } from "./types.js";
import { validateItemComponents } from "./validation/componentRules.js";
import { issue, pointerJoin } from "./validation/helpers.js";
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

function extractIconKey(iconComponent: unknown): string | undefined {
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

function summarize(issues: ValidationIssue[]): ValidationResult {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const item of issues) counts[item.severity] += 1;
  return { valid: counts.error === 0, issues, counts };
}

function hasLangKey(text: string, key: string): boolean {
  return text.split(/\r?\n/).some((line) => line.startsWith(`${key}=`));
}

export function validateProject(vfs: VirtualFileSystem): ValidationResult {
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
      issues.push(
        issue({
          severity: "error",
          code: "JSON_SYNTAX",
          title: "JSON 语法错误",
          path,
          message: `JSON 语法错误：${err instanceof Error ? err.message : String(err)}`,
          suggestion: "检查括号、引号与逗号是否配对；点击此条目可定位到出错位置。",
        }),
      );
    }
  }

  // 2. Manifest presence & schema validation
  for (const manifestPath of ["BP/manifest.json", "RP/manifest.json"]) {
    if (!vfs.has(manifestPath)) {
      issues.push(
        issue({
          severity: "error",
          code: "MISSING_MANIFEST",
          title: "缺少包清单",
          path: manifestPath,
          message: "缺少包清单，无法定位到文件。请补齐后重新导入。",
          suggestion: `在 ${manifestPath} 提供有效的 format_version 2 清单。`,
        }),
      );
      continue;
    }
    const data = parsedJson.get(manifestPath);
    if (parsedJson.has(manifestPath) && !validateManifestSchema(data)) {
      for (const err of validateManifestSchema.errors ?? []) {
        issues.push(
          issue({
            severity: "error",
            code: "MANIFEST_SCHEMA",
            title: "包清单格式错误",
            pointer: err.instancePath,
            path: manifestPath,
            message: `${err.instancePath || "/"} ${err.message ?? "schema violation"}`,
            suggestion:
              "对照 Bedrock format_version 2 清单结构检查 header、modules、dependencies 字段。",
          }),
        );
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
      issues.push(
        issue({
          severity: "warning",
          code: "BP_RP_UNLINKED",
          title: "行为包未关联当前资源包",
          path: "BP/manifest.json",
          pointer: "/dependencies",
          message: "行为包未关联当前资源包。可在项目设置中添加依赖。",
          suggestion: "在项目设置 → 依赖管理中把本项目资源包添加为行为包依赖。",
        }),
      );
    } else if (
      Array.isArray(linked.version) &&
      Array.isArray(rpManifest.header.version) &&
      linked.version.join(".") !== rpManifest.header.version.join(".")
    ) {
      issues.push(
        issue({
          severity: "warning",
          code: "BP_RP_VERSION",
          title: "行为包引用的资源包版本不一致",
          path: "BP/manifest.json",
          pointer: `/dependencies/${index}/version`,
          message: "行为包引用的资源包版本与当前资源包不一致。可在项目设置中同步版本。",
          suggestion: "在项目设置中同步两个包的版本号，或更新行为包依赖里的版本。",
        }),
      );
    }
  }

  // 4. Item atlas map for cross-file icon checks
  const itemAtlas = parsedJson.get("RP/textures/item_texture.json") as
    | { texture_data?: Record<string, { textures?: string | string[] }> }
    | undefined;
  const textureData = itemAtlas?.texture_data ?? {};

  // 5. Validate all BP/items/*.json files + component values + cross-file references
  const seenIdentifiers = new Map<string, string>();
  const itemIdentifiers = new Set<string>();
  for (const path of vfs.listFiles("BP/items/")) {
    if (!path.endsWith(".json")) continue;
    const data = parsedJson.get(path);
    if (!parsedJson.has(path)) continue;

    if (!validateItemSchema(data)) {
      for (const err of validateItemSchema.errors ?? []) {
        issues.push(
          issue({
            severity: "error",
            code: "ITEM_SCHEMA",
            title: "物品结构错误",
            pointer: err.instancePath,
            path,
            message: `${err.instancePath || "/"} ${err.message ?? "schema violation"}`,
            suggestion:
              "物品 JSON 需要包含 format_version、minecraft:item.description.identifier 与 components 对象。",
          }),
        );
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
    itemIdentifiers.add(identifier);

    const existingPath = seenIdentifiers.get(identifier);
    if (existingPath) {
      issues.push(
        issue({
          severity: "error",
          code: "DUPLICATE_IDENTIFIER",
          title: "物品标识符重复",
          path,
          pointer: "/minecraft:item/description/identifier",
          resource: identifier,
          message: `物品标识符「${identifier}」已在 ${existingPath} 中使用。`,
          suggestion: "为每个物品使用唯一的 identifier，或删除重复的物品文件。",
        }),
      );
    } else {
      seenIdentifiers.set(identifier, path);
    }

    const iconKey = extractIconKey(itemBody.components["minecraft:icon"]);
    if (iconKey) {
      const atlasEntry = textureData[iconKey];
      if (!atlasEntry || !atlasEntry.textures) {
        issues.push(
          issue({
            severity: "error",
            code: "MISSING_ICON_MAPPING",
            title: "图标未在 atlas 中注册",
            path,
            pointer: pointerJoin("/minecraft:item/components", "minecraft:icon"),
            resource: identifier,
            component: "minecraft:icon",
            message: `图标「${iconKey}」尚未在 RP/textures/item_texture.json 中注册。`,
            suggestion: `在 RP/textures/item_texture.json 的 texture_data 中添加键「${iconKey}」，并让它指向 textures/items/ 下的贴图路径。`,
          }),
        );
      } else {
        const texPaths = Array.isArray(atlasEntry.textures)
          ? atlasEntry.textures
          : [atlasEntry.textures];
        for (const relTex of texPaths) {
          const normalizedTex = /\.png$/i.test(relTex) ? `RP/${relTex}` : `RP/${relTex}.png`;
          if (!vfs.has(normalizedTex)) {
            issues.push(
              issue({
                severity: "error",
                code: "MISSING_TEXTURE_FILE",
                title: "图标引用的贴图文件不存在",
                path,
                pointer: pointerJoin("/minecraft:item/components", "minecraft:icon"),
                resource: identifier,
                component: "minecraft:icon",
                message: `图标「${iconKey}」引用的贴图文件 ${normalizedTex} 不存在。`,
                suggestion: `在贴图编辑器中新建或上传 ${normalizedTex}，或把 item_texture.json 中的路径改为已存在的贴图。`,
              }),
            );
          }
        }
      }
    }

    // Display name language key reference (only when the key follows the
    // item.<namespace:id>.name convention).
    const displayName = itemBody.components["minecraft:display_name"];
    const nameValue =
      displayName && typeof displayName === "object" && !Array.isArray(displayName)
        ? (displayName as { value?: unknown }).value
        : undefined;
    if (typeof nameValue === "string" && /^item\..+\.name$/.test(nameValue.trim())) {
      const langKey = nameValue.trim();
      const zh =
        vfs.readText("RP/texts/zh_CN.lang") ?? vfs.readText("BP/texts/zh_CN.lang") ?? "";
      const en =
        vfs.readText("RP/texts/en_US.lang") ?? vfs.readText("BP/texts/en_US.lang") ?? "";
      if (!hasLangKey(zh, langKey) && !hasLangKey(en, langKey)) {
        issues.push(
          issue({
            severity: "warning",
            code: "MISSING_LANG_KEY",
            title: "显示名称缺少语言条目",
            path,
            pointer: pointerJoin(
              "/minecraft:item/components",
              "minecraft:display_name",
              "value",
            ),
            resource: identifier,
            component: "minecraft:display_name",
            message: `显示名称引用的语言键「${langKey}」在 zh_CN.lang 与 en_US.lang 中都没有定义，游戏内可能直接显示键名。`,
            suggestion:
              "在物品信息中重新填写显示名称，或在 RP/texts/zh_CN.lang / en_US.lang 中添加该键。",
          }),
        );
      }
    }

    issues.push(...validateItemComponents(itemBody.components, { path, identifier }));
  }

  // 6. Recipe structure & item reference checks
  issues.push(...validateRecipes(vfs, { parsedJson, itemIdentifiers }));

  return summarize(issues);
}
