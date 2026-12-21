import type { ValidationIssue } from "@mc-studio/bedrock";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";

const SEVERITY_META: Record<
  ValidationIssue["severity"],
  { label: string; badge: string; card: string; icon: typeof AlertCircle }
> = {
  error: {
    label: "错误",
    badge: "border-red-400/40 bg-red-500/15 text-red-200",
    card: "border-red-400/25 bg-red-400/5 hover:border-red-300/50",
    icon: AlertCircle,
  },
  warning: {
    label: "警告",
    badge: "border-amber-400/40 bg-amber-500/15 text-amber-200",
    card: "border-amber-400/25 bg-amber-400/5 hover:border-amber-300/50",
    icon: TriangleAlert,
  },
  info: {
    label: "提示",
    badge: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    card: "border-sky-400/25 bg-sky-400/5 hover:border-sky-300/50",
    icon: Info,
  },
};

function formatPointer(pointer?: string): string | undefined {
  if (!pointer) return undefined;
  const segments = pointer
    .split("/")
    .slice(1)
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  return segments.length ? segments.join(" › ") : "/";
}

interface Props {
  issues: ValidationIssue[];
  onLocate: (issue: ValidationIssue) => void;
}

export function RecipeIssues({ issues, onLocate }: Props) {
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  const infos = issues.filter((issue) => issue.severity === "info").length;
  const summary = [
    errors ? `${errors} 个错误` : "",
    warnings ? `${warnings} 个警告` : "",
    infos ? `${infos} 条提示` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      aria-label="配方校验"
      data-recipe-issues
      data-issue-errors={errors}
      data-issue-warnings={warnings}
      className="min-w-0 space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-zinc-100">配方校验</h2>
        <span className="text-xs text-zinc-400" data-recipe-issues-summary>
          {summary || "无问题"}
        </span>
      </div>
      {issues.length === 0 ? (
        <p className="flex items-center gap-2 text-xs text-emerald-300">
          <CheckCircle2 size={15} aria-hidden="true" />
          当前配方通过 P0 校验。
        </p>
      ) : (
        <div className="space-y-1.5">
          {[...issues]
            .sort((a, b) => {
              const order = { error: 0, warning: 1, info: 2 } as const;
              return order[a.severity] - order[b.severity];
            })
            .map((issue, index) => {
              const meta = SEVERITY_META[issue.severity];
              const Icon = meta.icon;
              const field = formatPointer(issue.pointer);
              return (
                <button
                  key={`${issue.code}:${issue.pointer ?? ""}:${index}`}
                  type="button"
                  data-issue-code={issue.code}
                  data-issue-severity={issue.severity}
                  className={`block w-full min-w-0 rounded-lg border p-2.5 text-left ${meta.card}`}
                  onClick={() => onLocate(issue)}
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                    >
                      <Icon size={11} aria-hidden="true" />
                      {meta.label}
                    </span>
                    <strong className="min-w-0 flex-1 text-xs text-zinc-100">
                      {issue.title}
                    </strong>
                  </span>
                  <span className="mt-1 block break-words text-xs leading-relaxed text-zinc-200">
                    {issue.message}
                  </span>
                  {field && (
                    <span className="mt-1 block truncate text-[11px] text-zinc-500">
                      字段：<code>{field}</code>
                    </span>
                  )}
                  {issue.suggestion && (
                    <span className="mt-1 block text-[11px] leading-relaxed text-zinc-400">
                      建议：{issue.suggestion}
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      )}
    </section>
  );
}
