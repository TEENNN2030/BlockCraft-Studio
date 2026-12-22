import {
  type BedrockComponentSpec,
  type ComponentFieldSpec,
  getItemComponentSpec,
} from "../components/itemCatalog.js";
import { recipeItemId } from "../recipes.js";
import type { ValidationIssue } from "../types.js";
import {
  type IssueInput,
  isPlainObject,
  issue,
  pointerJoin,
  previewValue,
  typeName,
} from "./helpers.js";

type JsonObject = Record<string, unknown>;
type IssueBase = Omit<IssueInput, "severity" | "code" | "title" | "message" | "suggestion">;

const COMPONENTS_POINTER = "/minecraft:item/components";

/**
 * Well-known block / entity components that are never valid on item definitions.
 * Deliberately conservative: only components that are unambiguously documented
 * for blocks or entities are rejected; anything else unknown is reported as
 * info (minecraft namespace) or warning (other namespaces) instead of an error.
 */
const NON_ITEM_COMPONENT_LABELS: Record<string, string> = {
  "minecraft:destructible_by_mining": "方块组件",
  "minecraft:destructible_by_explosion": "方块组件",
  "minecraft:material_instances": "方块组件",
  "minecraft:selection_box": "方块组件",
  "minecraft:placement_filter": "方块组件",
  "minecraft:map_color": "方块组件",
  "minecraft:geometry": "方块 / 实体组件",
  "minecraft:collision_box": "方块 / 实体组件",
  "minecraft:loot": "方块 / 实体组件",
  "minecraft:health": "实体组件",
  "minecraft:movement": "实体组件",
  "minecraft:physics": "实体组件",
  "minecraft:type_family": "实体组件",
};

function nonItemComponentLabel(componentId: string): string | undefined {
  if (NON_ITEM_COMPONENT_LABELS[componentId]) return NON_ITEM_COMPONENT_LABELS[componentId];
  if (componentId.startsWith("minecraft:behavior.")) return "实体行为组件";
  return undefined;
}

function rangeText(field: ComponentFieldSpec): string {
  const { min, max, unit } = field;
  const range =
    min !== undefined && max !== undefined
      ? `${min}–${max}`
      : min !== undefined
        ? `≥ ${min}`
        : max !== undefined
          ? `≤ ${max}`
          : "";
  return unit && range ? `${range} ${unit}` : range;
}

function fieldTargetLabel(field: ComponentFieldSpec): string {
  return field.key === "$value" ? field.label : `${field.key}（${field.label}）`;
}

export interface ItemValidationContext {
  path: string;
  identifier: string;
}

/**
 * Validate the `components` object of a Bedrock item definition against the
 * component catalog (types, required fields, ranges, enums) plus a small set
 * of documented cross-component constraints.
 */
export function validateItemComponents(
  components: JsonObject,
  ctx: ItemValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const [componentId, value] of Object.entries(components)) {
    const pointer = pointerJoin(COMPONENTS_POINTER, componentId);
    const base: IssueBase = {
      path: ctx.path,
      pointer,
      resource: ctx.identifier,
      component: componentId,
    };

    const wrongResource = nonItemComponentLabel(componentId);
    if (wrongResource) {
      issues.push(
        issue({
          ...base,
          severity: "error",
          code: "COMPONENT_WRONG_RESOURCE",
          title: "组件不能用于物品",
          message: `「${componentId}」是${wrongResource}，不能写在物品定义（BP/items/*.json）的 components 中。`,
          suggestion: "从物品中移除该组件；它应写在方块或实体的定义文件里。",
        }),
      );
      continue;
    }

    if (componentId === "minecraft:display_name" && typeof value === "string" && value.trim())
      continue;
    if (componentId === "minecraft:icon") {
      validateIcon(value, base, issues);
      continue;
    }

    const spec = getItemComponentSpec(componentId);
    if (!spec) {
      if (componentId.startsWith("minecraft:")) {
        issues.push(
          issue({
            ...base,
            severity: "info",
            code: "UNKNOWN_COMPONENT",
            title: "未校验的物品组件",
            message: `组件「${componentId}」不在当前可视化组件目录中，本次只检查了 JSON 语法，未校验其字段值。`,
            suggestion: "如果它来自较新的游戏版本，请在 JSON 中自行核对字段；该提示不会阻止导出。",
          }),
        );
      } else {
        issues.push(
          issue({
            ...base,
            severity: "warning",
            code: "COMPONENT_UNKNOWN_NAMESPACE",
            title: "非标准命名空间的物品组件",
            message: `组件「${componentId}」不在 minecraft 命名空间下，不是标准的物品组件，游戏可能会忽略它。`,
            suggestion:
              "检查是否拼写错误；如果确实需要自定义逻辑，请确认游戏版本支持的自定义组件写法。",
          }),
        );
      }
      continue;
    }

    validateComponentValue(spec, value, ctx, pointer, issues);
  }

  issues.push(...validateComponentCombinations(components, ctx));
  return issues;
}

function validateIcon(value: unknown, base: IssueBase, issues: ValidationIssue[]): void {
  if (typeof value === "string") {
    if (!value.trim()) {
      issues.push(
        issue({
          ...base,
          severity: "error",
          code: "COMPONENT_EMPTY",
          title: "图标键名不能为空",
          message: "minecraft:icon 的字符串值不能为空。",
          suggestion:
            "填写 RP/textures/item_texture.json 中注册的图标键名，例如 myteam_ruby_sword。",
        }),
      );
    }
    return;
  }

  if (isPlainObject(value)) {
    const textures = value.textures;
    if (!isPlainObject(textures)) {
      issues.push(
        issue({
          ...base,
          severity: "error",
          code: "COMPONENT_TYPE",
          title: "图标组件结构错误",
          message:
            "minecraft:icon 使用对象写法时必须包含 textures 对象，当前对象缺少有效的 textures。",
          suggestion: '改为 { "textures": { "default": "图标键名" } }。',
        }),
      );
      return;
    }
    const def = textures.default;
    const defPointer = pointerJoin(base.pointer ?? COMPONENTS_POINTER, "textures", "default");
    if (def === undefined) {
      issues.push(
        issue({
          ...base,
          pointer: defPointer,
          severity: "error",
          code: "COMPONENT_REQUIRED",
          title: "缺少必填字段",
          message: "minecraft:icon.textures 缺少必填字段 default。",
          suggestion: '在 textures 中添加 "default": "图标键名"。',
        }),
      );
    } else if (typeof def !== "string" || !def.trim()) {
      issues.push(
        issue({
          ...base,
          pointer: defPointer,
          severity: "error",
          code: "COMPONENT_TYPE",
          title: "图标键名无效",
          message: `minecraft:icon.textures.default 必须是非空字符串，当前为${typeName(def)}。`,
          suggestion: "填写 RP/textures/item_texture.json 中注册的图标键名。",
        }),
      );
    }
    return;
  }

  issues.push(
    issue({
      ...base,
      severity: "error",
      code: "COMPONENT_TYPE",
      title: "图标组件类型错误",
      message: `minecraft:icon 必须是图标键名字符串或 { "textures": { "default": "键名" } } 对象，当前为${typeName(value)}。`,
      suggestion: '改为字符串键名，例如 "myteam_ruby_sword"。',
    }),
  );
}

function validateComponentValue(
  spec: BedrockComponentSpec,
  value: unknown,
  ctx: ItemValidationContext,
  pointer: string,
  issues: ValidationIssue[],
): void {
  const base: IssueBase = {
    path: ctx.path,
    pointer,
    resource: ctx.identifier,
    component: spec.id,
  };

  if (spec.valueMode === "primitive") {
    const field = spec.fields[0];
    if (field) validateField(spec, field, value, pointer, base, issues);
    return;
  }

  if (!isPlainObject(value)) {
    issues.push(
      issue({
        ...base,
        severity: "error",
        code: "COMPONENT_TYPE",
        title: "组件值类型错误",
        message: `组件「${spec.label}」需要一个对象（{ ... }），当前为${typeName(value)}。`,
        suggestion: `改为对象，例如 ${previewValue(spec.defaultValue)}。`,
      }),
    );
    return;
  }

  for (const field of spec.fields) {
    const fieldPointer = pointerJoin(pointer, field.key);
    if (!(field.key in value) || value[field.key] === undefined) {
      if (field.required) {
        const fallback = isPlainObject(spec.defaultValue)
          ? spec.defaultValue[field.key]
          : undefined;
        issues.push(
          issue({
            ...base,
            pointer: fieldPointer,
            severity: "error",
            code: "COMPONENT_REQUIRED",
            title: "缺少必填字段",
            message: `组件「${spec.label}」缺少必填字段「${field.key}」（${field.label}）。`,
            suggestion:
              fallback !== undefined
                ? `补充 ${field.key}，例如 ${previewValue(fallback)}。`
                : `补充必填字段 ${field.key}。`,
          }),
        );
      }
      continue;
    }
    validateField(spec, field, value[field.key], fieldPointer, base, issues);
  }
}

function validateField(
  spec: BedrockComponentSpec,
  field: ComponentFieldSpec,
  value: unknown,
  pointer: string,
  base: IssueBase,
  issues: ValidationIssue[],
): void {
  const target = fieldTargetLabel(field);
  const range = rangeText(field);

  switch (field.type) {
    case "block":
    case "entity":
    case "rules":
    case "interaction": {
      const fail = (at: string, reason: string) =>
        issues.push(
          issue({
            ...base,
            pointer: at,
            code: "COMPONENT_RULE",
            severity: "error",
            title: `${field.label}配置无效`,
            message: `${field.label}：${reason}`,
          }),
        );
      const id = (v: unknown) => typeof v === "string" && recipeItemId.test(v);
      const block = (v: unknown, tags = false) =>
        id(v) ||
        (isPlainObject(v) &&
          (id(v.name) || (tags && typeof v.tags === "string" && !!v.tags.trim())));
      const amount = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
      if (field.type === "interaction") {
        if (typeof value !== "boolean" && !(typeof value === "string" && value.trim()))
          fail(pointer, "需要布尔值或非空按钮文字。");
      } else if (field.type === "block" || field.type === "entity") {
        if (field.type === "block" ? !block(value) : !id(value))
          fail(pointer, "请填写带命名空间的 ID。");
      } else if (!Array.isArray(value) || (field.required && !value.length)) {
        fail(pointer, field.required ? "至少需要一条规则。" : "需要数组。");
      } else {
        value.forEach((row, i) => {
          const at = pointerJoin(pointer, i);
          if (field.key === "tags") {
            if (!id(row)) fail(at, "请填写带命名空间的标签。");
          } else if (["use_on", "dispense_on"].includes(field.key)) {
            if (!block(row, true)) fail(at, "请指定方块或标签。");
          } else if (!isPlainObject(row)) fail(at, "规则必须是对象。");
          else if (field.key === "destroy_speeds") {
            if (!block(row.block, true)) fail(`${at}/block`, "请指定方块或标签。");
            if (!amount(row.speed)) fail(`${at}/speed`, "挖掘速度必须是非负数。");
          } else if (field.key === "repair_items") {
            const items = Array.isArray(row.items) ? row.items : [row.items];
            if (!items.length || !items.every(id)) fail(`${at}/items`, "请提供有效的修复材料 ID。");
            if (
              !amount(row.repair_amount) &&
              !(typeof row.repair_amount === "string" && row.repair_amount.trim())
            )
              fail(`${at}/repair_amount`, "恢复量必须为非负数或表达式。");
          } else if (field.key === "ammunition") {
            if (!id(row.item)) fail(`${at}/item`, "请提供有效的弹药 ID。");
            for (const key of ["search_inventory", "use_in_creative", "use_offhand"]) {
              if (key in row && typeof row[key] !== "boolean")
                fail(`${at}/${key}`, "弹药选项必须为布尔值。");
            }
          }
        });
      }
      return;
    }
    case "integer":
    case "number": {
      const numericType = field.type === "integer" ? "整数" : "数字";
      const isNumber = typeof value === "number" && Number.isFinite(value);
      const isInteger = isNumber && Number.isInteger(value);
      if (!isNumber || (field.type === "integer" && !isInteger)) {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_TYPE",
            title: "字段类型错误",
            message: `「${target}」必须是${numericType}，当前为${typeName(value)} ${previewValue(value)}。`,
            suggestion: `将 ${field.key === "$value" ? spec.label : field.key} 改为${numericType}${range ? `（允许范围 ${range}）` : ""}。`,
          }),
        );
        return;
      }
      const { min, max } = field;
      const tooLow = min !== undefined && value < min;
      const tooHigh = max !== undefined && value > max;
      if (tooLow || tooHigh) {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_RANGE",
            title: "数值超出允许范围",
            message: `「${target}」为 ${value}，${tooLow ? "小于下限" : "大于上限"}（允许范围 ${range}）。`,
            suggestion: `将 ${field.key === "$value" ? spec.label : field.key} 修改为 ${range} 范围内的${numericType}。`,
          }),
        );
      }
      return;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_TYPE",
            title: "字段类型错误",
            message: `「${target}」必须是布尔值 true / false，当前为${typeName(value)} ${previewValue(value)}。`,
            suggestion: `将 ${field.key === "$value" ? spec.label : field.key} 改为 true 或 false。`,
          }),
        );
      }
      return;
    }
    case "string": {
      if (typeof value !== "string") {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_TYPE",
            title: "字段类型错误",
            message: `「${target}」必须是字符串，当前为${typeName(value)} ${previewValue(value)}。`,
            suggestion: `将 ${field.key === "$value" ? spec.label : field.key} 改为非空文本。`,
          }),
        );
        return;
      }
      if (!value.trim()) {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_EMPTY",
            title: "字段不能为空",
            message: `「${target}」不能为空字符串。`,
            suggestion: field.placeholder
              ? `填写非空文本，例如 ${field.placeholder}。`
              : "填写非空文本。",
          }),
        );
      }
      return;
    }
    case "enum": {
      const allowed = (field.options ?? []).map((option) => option.value);
      if (typeof value !== "string" || !allowed.includes(value)) {
        issues.push(
          issue({
            ...base,
            pointer,
            severity: "error",
            code: "COMPONENT_ENUM",
            title: "枚举值不合法",
            message: `「${target}」的值 ${previewValue(value)} 不在允许的枚举值中。`,
            suggestion: `使用以下值之一：${allowed.join("、")}。`,
          }),
        );
      }
      return;
    }
  }
}

/**
 * Cross-component checks. These are reported as warnings because they describe
 * combinations that the game may tolerate or reject depending on version.
 */
function validateComponentCombinations(
  components: JsonObject,
  ctx: ItemValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const stack = components["minecraft:max_stack_size"];
  for (const [component, dependency] of [
    ["repairable", "durability"],
    ["throwable", "projectile"],
  ] as const) {
    const key = `minecraft:${component}`;
    if (key in components && !(`minecraft:${dependency}` in components)) {
      issues.push(
        issue({
          path: ctx.path,
          component: key,
          pointer: pointerJoin(COMPONENTS_POINTER, key),
          severity: "warning",
          code: "COMPONENT_DEPENDENCY",
          title: "缺少关联组件",
          message: `${key} 通常需要同时设置 minecraft:${dependency}。`,
        }),
      );
    }
  }
  const stackValid =
    typeof stack === "number" && Number.isInteger(stack) && stack > 1 && stack <= 64;
  const stackPointer = pointerJoin(COMPONENTS_POINTER, "minecraft:max_stack_size");

  if (stackValid && "minecraft:durability" in components) {
    issues.push(
      issue({
        path: ctx.path,
        pointer: stackPointer,
        resource: ctx.identifier,
        component: "minecraft:max_stack_size",
        severity: "warning",
        code: "COMPONENT_STACK_DURABILITY",
        title: "堆叠数与耐久度可能冲突",
        message: `最大堆叠数为 ${stack}，同时配置了耐久度；带有耐久度的物品通常应把最大堆叠数设为 1，否则游戏内表现可能异常。`,
        suggestion: "将 minecraft:max_stack_size 设为 1，或移除 minecraft:durability。",
      }),
    );
  }

  if (stackValid && "minecraft:wearable" in components) {
    issues.push(
      issue({
        path: ctx.path,
        pointer: stackPointer,
        resource: ctx.identifier,
        component: "minecraft:max_stack_size",
        severity: "warning",
        code: "COMPONENT_STACK_WEARABLE",
        title: "堆叠数与可穿戴属性可能冲突",
        message: `最大堆叠数为 ${stack}，同时配置了可穿戴护甲；可穿戴物品通常不应堆叠。`,
        suggestion: "将 minecraft:max_stack_size 设为 1，或移除 minecraft:wearable。",
      }),
    );
  }

  if (!("minecraft:icon" in components)) {
    issues.push(
      issue({
        path: ctx.path,
        pointer: COMPONENTS_POINTER,
        resource: ctx.identifier,
        severity: "warning",
        code: "MISSING_ICON_COMPONENT",
        title: "缺少物品图标组件",
        message: "物品没有配置 minecraft:icon，游戏内可能显示为缺失贴图。",
        suggestion: "添加 minecraft:icon，并在 RP/textures/item_texture.json 中注册对应贴图。",
      }),
    );
  }

  return issues;
}
