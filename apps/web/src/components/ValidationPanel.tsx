import type { ValidationIssue } from "@mc-studio/bedrock";
import { type ParseError, findNodeAtLocation, parseTree } from "jsonc-parser";
import { ArrowUpRight, CheckCircle2, Download } from "lucide-react";
import { useProjectStore } from "../store/projectStore.js";
import { BackupButton } from "./BackupButton.js";
import { Panel } from "./Panel.js";

export function issueRange(content: string, issue: Pick<ValidationIssue, "pointer">) {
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

interface Props {
  onClose: () => void;
  onLocate: () => void;
  onExport?: () => void;
}

export function ValidationPanel({ onClose, onLocate, onExport }: Props) {
  const { validation, snapshot, selectFile } = useProjectStore();
  const errors = validation.issues.filter((issue) => issue.severity === "error");
  const infos = validation.issues.filter((issue) => issue.severity === "info");
  const warnings = validation.issues.filter((issue) => issue.severity === "warning");
  return (
    <Panel title={onExport ? "导出前检查" : "项目校验"} onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 [overflow-wrap:anywhere]">
        {!validation.issues.length ? (
          <p className="flex gap-2 text-emerald-300">
            <CheckCircle2 size={18} />
            已检查的规则未发现问题。
          </p>
        ) : (
          <div>
            <strong>
              {errors.length} 个错误 · {warnings.length} 个警告 · {infos.length} 条提示
            </strong>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              {onExport && "导出的包可能无法正常加载。"}点击问题可在文件中定位。
            </p>
          </div>
        )}
        <div className="rounded-lg border border-ink/10 p-3 text-xs leading-5 text-zinc-400">
          <strong>检查范围</strong> · JSON
          语法、包清单、目录内物品组件、三类基础配方及可识别的资源引用。不能替代游戏实测。
          {validation.unchecked.length > 0 && (
            <details className="mt-2 text-amber-300">
              <summary>另有 {validation.unchecked.length} 个文件未做完整语义检查</summary>
              {validation.unchecked.map((path) => (
                <p key={path} className="break-all">
                  {path}
                </p>
              ))}
            </details>
          )}
        </div>
        {[...errors, ...warnings, ...infos].map((issue) => {
          const entry = snapshot.files[issue.path];
          return (
            <button
              type="button"
              key={`${issue.code}:${issue.path}:${issue.pointer}:${issue.message}`}
              disabled={entry?.kind !== "text"}
              onClick={() => {
                if (entry?.kind !== "text") return;
                selectFile(issue.path, issueRange(entry.content, issue));
                onLocate();
              }}
              className={`block w-full rounded-xl border p-3 text-left enabled:hover:border-current ${issue.severity === "error" ? "border-red-400/20 bg-red-400/5 text-red-300" : "border-amber-400/20 bg-amber-400/5 text-amber-300"}`}
            >
              <span className="flex items-start justify-between gap-2">
                <code className="text-xs">{issue.path}</code>
                {entry?.kind === "text" && <ArrowUpRight size={16} className="shrink-0" />}
              </span>
              <span className="mt-1 block text-zinc-200">
                {issue.severity === "info" ? "提示 · " : ""}
                {issue.message}
              </span>
              {issue.pointer && (
                <code className="mt-1 block break-all text-xs">{issue.pointer}</code>
              )}
              {issue.suggestion && (
                <span className="mt-1 block text-xs text-zinc-400">{issue.suggestion}</span>
              )}
            </button>
          );
        })}
      </div>
      {onExport && errors.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ink/8 p-4">
          <p role="alert" className="mr-auto text-xs text-red-300">
            存在 {errors.length} 个错误，无法导出。
          </p>
          <BackupButton />
          <button type="button" className="action" onClick={onClose}>
            关闭
          </button>
        </div>
      )}
      {onExport && !errors.length && (
        <div className="flex shrink-0 justify-end gap-2 border-t border-ink/8 p-4">
          <button type="button" className="action" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="action border border-amber-400/40 text-amber-300"
            onClick={onExport}
          >
            <Download size={16} />
            仍然导出
          </button>
        </div>
      )}
    </Panel>
  );
}
