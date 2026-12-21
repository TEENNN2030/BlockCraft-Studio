import type { ValidationIssue, ValidationSeverity } from "../types.js";

export interface IssueInput {
  severity: ValidationSeverity;
  code: string;
  title: string;
  message: string;
  path: string;
  pointer?: string;
  suggestion?: string;
  resource?: string;
  component?: string;
}

export function issue(input: IssueInput): ValidationIssue {
  return { ...input };
}

export function escapePointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** Join a base JSON Pointer with path segments, escaping each segment. */
export function pointerJoin(base: string, ...segments: Array<string | number>): string {
  return base + segments.map((segment) => `/${escapePointerSegment(String(segment))}`).join("");
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Short Chinese type name used in validation messages. */
export function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "数组";
  if (typeof value === "string") return "字符串";
  if (typeof value === "number") return Number.isInteger(value) ? "整数" : "数字";
  if (typeof value === "boolean") return "布尔值";
  if (typeof value === "object") return "对象";
  return typeof value;
}

/** Compact JSON preview for error messages, truncated to keep messages readable. */
export function previewValue(value: unknown, maxLength = 48): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
