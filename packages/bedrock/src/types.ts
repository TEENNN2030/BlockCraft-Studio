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
  title?: string;
  suggestion?: string;
  resource?: string;
  component?: string;
  code: string;
  path: string;
  /** JSON Pointer to the affected field or its nearest existing parent. */
  pointer?: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  counts: Record<ValidationSeverity, number>;
  unchecked: string[];
}
