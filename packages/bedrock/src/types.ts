export type VfsEntry =
  | {
      kind: "text";
      content: string;
    }
  | {
      kind: "binary";
      /** Base64-encoded binary payload so snapshots stay JSON-serializable across client/server. */
      base64: string;
    };

export interface VfsSnapshot {
  version: 1;
  files: Record<string, VfsEntry>;
}

export interface AddonProjectMeta {
  name: string;
  description: string;
  namespace: string;
  version?: [number, number, number];
  bpHeaderUuid?: string;
  bpModuleUuid?: string;
  rpHeaderUuid?: string;
  rpModuleUuid?: string;
}

export interface ItemDefinitionInput {
  namespace: string;
  id: string;
  displayNameZh: string;
  displayNameEn?: string;
  category?: "equipment" | "items" | "nature" | "construction";
  maxStackSize?: number;
  damage?: number;
  durability?: number;
  handEquipped?: boolean;
  createPlaceholderTexture?: boolean;
}

export type ValidationSeverity = "error" | "warning" | "info";

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  /** Short human-readable title, e.g. "数值超出允许范围". */
  title: string;
  /** Detailed explanation including the actual and expected values. */
  message: string;
  /** Optional fix hint shown in the validation panel. */
  suggestion?: string;
  path: string;
  /** JSON Pointer to the affected field or its nearest existing parent. */
  pointer?: string;
  /** Addon resource the issue belongs to, e.g. item or recipe identifier. */
  resource?: string;
  /** Component id when the issue is about a single item component. */
  component?: string;
}

export interface ValidationCounts {
  error: number;
  warning: number;
  info: number;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  counts: ValidationCounts;
}
