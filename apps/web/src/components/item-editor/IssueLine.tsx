import type { ValidationIssue } from "@mc-studio/bedrock";
import { AlertCircle, Info, TriangleAlert } from "lucide-react";

export function IssueLine({ issue }: { issue: ValidationIssue }) {
  const isError = issue.severity === "error";
  const isWarning = issue.severity === "warning";
  const Icon = isError ? AlertCircle : isWarning ? TriangleAlert : Info;
  const color = isError ? "text-red-300" : isWarning ? "text-amber-300" : "text-sky-300";
  return (
    <p
      role={isError ? "alert" : undefined}
      className={`flex gap-1.5 text-[11px] leading-relaxed ${color}`}
    >
      <Icon size={13} className="mt-0.5 shrink-0" />
      <span>
        <strong className="font-medium">{issue.title}：</strong>
        {issue.message}
        {issue.suggestion && <span className="block text-zinc-400">建议：{issue.suggestion}</span>}
      </span>
    </p>
  );
}
