import type { ValidationIssue, ValidationResult } from "@mc-studio/bedrock";
import { findNodeAtLocation, parseTree, type ParseError } from "jsonc-parser";
import { ArrowUpRight, CheckCircle2, Download } from "lucide-react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";

function issueRange(content: string, issue: ValidationIssue) {
  const errors: ParseError[] = [];
  const root = parseTree(content, errors, { disallowComments: true });
  const error = errors[0];
  if (error) return { start: error.offset, end: error.offset + Math.max(error.length, 1) };
  const segments = (issue.pointer ?? "").split("/").slice(1);
  let node = root;
  for (const segment of segments) {
    if (!node) break;
    const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
    const next = findNodeAtLocation(node, [node.type === "array" ? Number(key) : key]);
    if (!next) break;
    node = next;
  }
  const target = node?.parent?.type === "property" ? node.parent.children?.[0] : node;
  const start = target?.offset ?? 0;
  return { start, end: start + (target === root ? 1 : (target?.length ?? 1)) };
}

function formatPointer(pointer?: string): string | undefined {
  if (!pointer) return undefined;
  const segments = pointer
    .split("/")
    .slice(1)
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  return segments.length ? segments.join(" › ") : "/";
}

const SEVERITY_META: Record<
  ValidationIssue["severity"],
  { label: string; badge: string; card: string }
> = {
  error: {
    label: "错误",
    badge: "border-red-400/40 bg-red-500/15 text-red-200",
    card: "border-red-400/25 bg-red-400/5",
  },
  warning: {
    label: "警告",
    badge: "border-amber-400/40 bg-amber-500/15 text-amber-200",
    card: "border-amber-400/25 bg-amber-400/5",
  },
  info: {
    label: "提示",
    badge: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    card: "border-sky-400/25 bg-sky-400/5",
  },
};

interface Props {
  onClose: () => void;
  onLocate: () => void;
  onExport?: () => void;
  /** Fresh validation result to display instead of the store's cached state (export check). */
  result?: ValidationResult;
}

export function ValidationPanel({ onClose, onLocate, onExport, result }: Props) {
  const { validation, snapshot, selectFile } = useProjectStore();
  const shown = result ?? validation;
  const errors = shown.issues.filter((issue) => issue.severity === "error");
  const warnings = shown.issues.filter((issue) => issue.severity === "warning");
  const infos = shown.issues.filter((issue) => issue.severity === "info");
  const exportMode = !!onExport;
  const summary = [
    errors.length ? `${errors.length} 个错误` : "",
    warnings.length ? `${warnings.length} 个警告` : "",
    infos.length ? `${infos.length} 条提示` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Panel title={exportMode ? "导出前检查" : "项目校验"} onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 [overflow-wrap:anywhere]">
        {shown.issues.length === 0 ? (
          <p className="flex gap-2 text-emerald-300">
            <CheckCircle2 size={18} />
            行为包和资源包已通过校验。
          </p>
        ) : (
          <div>
            <strong>{summary}</strong>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              {exportMode
                ? errors.length
                  ? "存在错误，导出已被阻止。请修复以下问题后重新导出。"
                  : warnings.length
                    ? "存在警告，仍可导出，但导出包在游戏中可能表现异常。"
                    : "没有会阻止导出的问题。"
                : "点击问题可在文件中定位。"}
            </p>
          </div>
        )}
        {[...errors, ...warnings, ...infos].map((issue) => {
          const entry = snapshot.files[issue.path];
          const meta = SEVERITY_META[issue.severity];
          const field = formatPointer(issue.pointer);
          return (
            <button
              type="button"
              key={`${issue.code}:${issue.path}:${issue.pointer ?? ""}:${issue.message}`}
              disabled={entry?.kind !== "text"}
              onClick={() => {
                if (entry?.kind !== "text") return;
                selectFile(issue.path, issueRange(entry.content, issue));
                onLocate();
              }}
              className={`block w-full rounded-xl border p-3 text-left enabled:hover:border-zinc-500 ${meta.card}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                  >
                    {meta.label}
                  </span>
                  <strong className="text-sm text-zinc-100">{issue.title}</strong>
                </span>
                {entry?.kind === "text" && (
                  <ArrowUpRight size={16} className="shrink-0 text-zinc-400" />
                )}
              </span>
              <span className="mt-1.5 block text-sm leading-relaxed text-zinc-200">
                {issue.message}
              </span>
              <span className="mt-2 grid gap-0.5 text-[11px] leading-relaxed text-zinc-400">
                <span>
                  <span className="text-zinc-500">文件：</span>
                  <code>{issue.path}</code>
                </span>
                {field && (
                  <span>
                    <span className="text-zinc-500">字段：</span>
                    <code>{field}</code>
                  </span>
                )}
                {issue.component && (
                  <span>
                    <span className="text-zinc-500">组件：</span>
                    <code>{issue.component}</code>
                  </span>
                )}
                {issue.resource && (
                  <span>
                    <span className="text-zinc-500">资源：</span>
                    <code>{issue.resource}</code>
                  </span>
                )}
              </span>
              {issue.suggestion && (
                <span className="mt-1.5 block text-xs leading-relaxed text-zinc-300">
                  <span className="text-zinc-500">建议：</span>
                  {issue.suggestion}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {exportMode && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-800 p-4">
          {errors.length > 0 ? (
            <>
              <p role="alert" className="mr-auto text-xs text-red-300">
                存在 {errors.length} 个错误，无法导出。
              </p>
              <button type="button" className="action" onClick={onClose}>
                关闭
              </button>
            </>
          ) : (
            <>
              {warnings.length > 0 && (
                <p className="mr-auto text-xs text-amber-200">
                  忽略 {warnings.length} 个警告并导出？
                </p>
              )}
              <button type="button" className="action" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="action border border-amber-400/40 text-amber-300"
                onClick={onExport}
              >
                <Download size={16} />
                {warnings.length > 0 ? "仍然导出" : "导出"}
              </button>
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
