/**
 * Local Monaco Editor setup for BlockCraft-Studio.
 *
 * Everything here is bundled by Vite from the local `monaco-editor` package:
 * - no `@monaco-editor/loader`, no AMD loader, no jsDelivr or other public CDN;
 * - only the editor core, editor features, JSON language service and the JS/TS
 *   tokenizers (for syntax highlighting) are imported;
 * - the editor worker and JSON worker are imported with Vite's `?worker` helper so
 *   both dev and production load them from the app's own origin.
 */
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/features/register.all.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/typescript/register.js";
import type { DiagnosticsOptions } from "monaco-editor/languages/features/json/register.js";
import { jsonDefaults } from "monaco-editor/languages/features/json/register.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";

export const MONACO_WORKER_ERROR_EVENT = "studio:monaco-worker-error";

export interface MonacoWorkerErrorDetail {
  label: string;
  message: string;
}

function trackWorker(worker: Worker, label: string): Worker {
  worker.addEventListener("error", (event) => {
    window.dispatchEvent(
      new CustomEvent<MonacoWorkerErrorDetail>(MONACO_WORKER_ERROR_EVENT, {
        detail: {
          label,
          message: event.message || "Worker 脚本加载失败",
        },
      }),
    );
  });
  return worker;
}

globalThis.MonacoEnvironment = {
  getWorker(_workerId, label) {
    if (label === "json") return trackWorker(new JsonWorker(), "json");
    return trackWorker(new EditorWorker(), "editor");
  },
};

/** Strict JSON diagnostics: the project only edits strict JSON documents. */
export const JSON_DIAGNOSTICS_OPTIONS: DiagnosticsOptions = {
  validate: true,
  allowComments: false,
  comments: "error",
  trailingCommas: "error",
  schemas: [],
  enableSchemaRequest: false,
  schemaValidation: "warning",
  schemaRequest: "warning",
};

let jsonConfigured = false;

/** Registers JSON diagnostics and formatting options once per page. */
export function configureJsonLanguage(): void {
  if (jsonConfigured) return;
  jsonConfigured = true;
  jsonDefaults.setDiagnosticsOptions({ ...JSON_DIAGNOSTICS_OPTIONS });
  jsonDefaults.setModeConfiguration({
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
    completionItems: true,
    hovers: true,
    documentSymbols: true,
    tokens: true,
    colors: true,
    foldingRanges: true,
    diagnostics: true,
    selectionRanges: true,
  });
}

/**
 * Forces Monaco's JSON language service to drop its current worker client so the next
 * validation/format request creates a fresh worker (used by the "重试" action).
 */
export function resetJsonWorker(): void {
  jsonDefaults.setDiagnosticsOptions({ ...jsonDefaults.diagnosticsOptions });
}

export { monaco };

declare global {
  interface Window {
    /** Diagnostics hook: the locally bundled Monaco instance (used by automated tests). */
    __mcStudioMonaco?: typeof monaco;
  }
}

if (typeof window !== "undefined") {
  window.__mcStudioMonaco = monaco;
}
