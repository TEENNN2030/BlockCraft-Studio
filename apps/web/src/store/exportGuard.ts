import {
  type ValidationResult,
  type VfsSnapshot,
  VirtualFileSystem,
  validateProject,
} from "@mc-studio/bedrock";

export type ExportReason = "clean" | "warnings" | "errors";

export interface ExportDecision {
  /** False when errors exist and the export must be blocked. */
  allowed: boolean;
  /** True when the project can be exported but the user must confirm first. */
  needsConfirmation: boolean;
  reason: ExportReason;
}

export interface ExportCheck {
  result: ValidationResult;
  decision: ExportDecision;
}

/**
 * Export policy: errors block the export, warnings require explicit
 * confirmation, info messages never block or require confirmation.
 */
export function decideExport(result: ValidationResult): ExportDecision {
  const { error, warning } = result.counts;
  if (error > 0) return { allowed: false, needsConfirmation: false, reason: "errors" };
  if (warning > 0) return { allowed: true, needsConfirmation: true, reason: "warnings" };
  return { allowed: true, needsConfirmation: false, reason: "clean" };
}

/**
 * Validates the given snapshot from scratch. Export must call this with the
 * latest snapshot instead of trusting a previously rendered validation state.
 */
export function checkProjectForExport(snapshot: VfsSnapshot): ExportCheck {
  const result = validateProject(VirtualFileSystem.fromSnapshot(snapshot));
  return { result, decision: decideExport(result) };
}
