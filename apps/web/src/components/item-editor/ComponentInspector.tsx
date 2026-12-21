import {
  type BedrockComponentSpec,
  COMPONENT_CATEGORY_LABELS,
  type ComponentFieldSpec,
  type ParsedItemDocument,
  type ValidationIssue,
  getItemComponentSpec,
} from "@mc-studio/bedrock";
import { Code2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useProjectStore } from "../../store/projectStore.js";
import { IssueLine } from "./IssueLine.js";
import {
  componentPointer,
  fieldRangeHint,
  issuesForField,
  readComponentFieldValue,
  writeComponentFieldValue,
} from "./itemEditorUtils.js";

function NumberField({
  spec,
  field,
  value,
  hasError,
  inputId,
  onCommit,
}: {
  spec: BedrockComponentSpec;
  field: ComponentFieldSpec;
  value: unknown;
  hasError: boolean;
  inputId: string;
  onCommit: (next: number) => void;
}) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const [draft, setDraft] = useState(numeric === undefined ? "" : String(numeric));

  useEffect(() => {
    setDraft(numeric === undefined ? "" : String(numeric));
  }, [numeric]);

  return (
    <div className="flex items-center gap-2">
      <input
        id={inputId}
        type="number"
        inputMode={field.type === "integer" ? "numeric" : "decimal"}
        min={field.min}
        max={field.max}
        step={field.step ?? (field.type === "integer" ? 1 : 0.1)}
        aria-invalid={hasError || undefined}
        aria-label={`${spec.label} ${field.label}`}
        className={`control w-full text-sm tabular-nums ${hasError ? "border-red-500/70 focus:border-red-400" : ""}`}
        value={draft}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          const num =
            field.type === "integer" ? Number.parseInt(raw, 10) : Number.parseFloat(raw);
          if (Number.isFinite(num)) onCommit(num);
        }}
        onBlur={() => setDraft(numeric === undefined ? "" : String(numeric))}
      />
      {field.unit && <span className="w-7 shrink-0 text-xs text-zinc-400">{field.unit}</span>}
    </div>
  );
}

function FieldEditor({
  spec,
  field,
  rawValue,
  filePath,
  issues,
}: {
  spec: BedrockComponentSpec;
  field: ComponentFieldSpec;
  rawValue: unknown;
  filePath: string;
  issues: ValidationIssue[];
}) {
  const setItemComponentValue = useProjectStore((state) => state.setItemComponentValue);
  const value = readComponentFieldValue(spec, rawValue, field);
  const fieldIssues = issuesForField(issues, filePath, spec.id, field.key);
  const hasError = fieldIssues.some((issue) => issue.severity === "error");
  const inputId = `${spec.id}-${field.key}`;
  const rangeHint = fieldRangeHint(field);

  function commit(next: unknown) {
    setItemComponentValue(filePath, spec.id, writeComponentFieldValue(spec, rawValue, field, next));
  }

  return (
    <div className="space-y-1.5 py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-zinc-200"
        >
          <span className="truncate">{field.label}</span>
          {field.required && (
            <span className="shrink-0 rounded bg-red-500/10 px-1 py-px text-[10px] font-normal text-red-300">
              必填
            </span>
          )}
        </label>
        {rangeHint && (
          <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">{rangeHint}</span>
        )}
      </div>

      {(field.type === "integer" || field.type === "number") && (
        <NumberField
          spec={spec}
          field={field}
          value={value}
          hasError={hasError}
          inputId={inputId}
          onCommit={commit}
        />
      )}

      {field.type === "boolean" && (
        <button
          id={inputId}
          type="button"
          role="switch"
          aria-checked={Boolean(value)}
          aria-label={`${spec.label} ${field.label}`}
          onClick={() => commit(!value)}
          className={`flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
            value
              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
              : "border-zinc-700 bg-zinc-950 text-zinc-400"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${value ? "bg-emerald-400" : "bg-zinc-600"}`}
          />
          {value ? "已开启" : "已关闭"}
        </button>
      )}

      {field.type === "enum" && (
        <select
          id={inputId}
          aria-label={`${spec.label} ${field.label}`}
          aria-invalid={hasError || undefined}
          className={`control w-full text-sm ${hasError ? "border-red-500/70" : ""}`}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => commit(event.target.value)}
        >
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}

      {field.type === "string" && (
        <input
          id={inputId}
          type="text"
          aria-label={`${spec.label} ${field.label}`}
          aria-invalid={hasError || undefined}
          placeholder={field.placeholder}
          className={`control w-full text-sm ${hasError ? "border-red-500/70 focus:border-red-400" : ""}`}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => commit(event.target.value)}
        />
      )}

      <p className="text-[11px] leading-relaxed text-zinc-500">{field.description}</p>
      {fieldIssues.map((issue, index) => (
        <IssueLine key={`${issue.code}:${issue.pointer ?? ""}:${index}`} issue={issue} />
      ))}
    </div>
  );
}

interface Props {
  doc: ParsedItemDocument;
  filePath: string;
  componentId: string;
  issues: ValidationIssue[];
  onRequestRemove: (id: string) => void;
  onSwitchToCode: () => void;
}

export function ComponentInspector({
  doc,
  filePath,
  componentId,
  issues,
  onRequestRemove,
  onSwitchToCode,
}: Props) {
  const spec = getItemComponentSpec(componentId);
  const value = doc.components[componentId];
  const basePointer = componentPointer(componentId);
  // Field-level issues are rendered under their own input; only keep component-level
  // issues that are not already covered by a field (e.g. a malformed object component).
  const fieldIssues = new Set<ValidationIssue>();
  if (spec) {
    for (const field of spec.fields) {
      for (const issue of issuesForField(issues, filePath, componentId, field.key)) {
        fieldIssues.add(issue);
      }
    }
  }
  const topIssues = issues.filter(
    (issue) =>
      issue.path === filePath && issue.pointer === basePointer && !fieldIssues.has(issue),
  );
  const title = spec?.label ?? componentId;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-zinc-800 px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                {spec ? COMPONENT_CATEGORY_LABELS[spec.category] : "未识别"}
              </span>
            </div>
            <code className="mt-1 block font-mono break-all text-[11px] text-emerald-300/80">
              {componentId}
            </code>
          </div>
          <button
            type="button"
            aria-label={`移除${title}`}
            title="移除组件"
            onClick={() => onRequestRemove(componentId)}
            className="action min-h-8 shrink-0 px-2 text-zinc-400 hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 size={15} />
          </button>
        </div>
        {spec && (
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">{spec.summary}</p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {topIssues.length > 0 && (
          <div className="mb-4 space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
            {topIssues.map((issue, index) => (
              <IssueLine key={`${issue.code}:${issue.pointer ?? ""}:${index}`} issue={issue} />
            ))}
          </div>
        )}

        {spec ? (
          <div className="divide-y divide-zinc-800/70">
            {spec.fields.map((field) => (
              <FieldEditor
                key={field.key}
                spec={spec}
                field={field}
                rawValue={value}
                filePath={filePath}
                issues={issues}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-zinc-400">
              该组件不在当前可视化组件目录中，无法用表单编辑；可以在 JSON 中直接修改它的字段。
            </p>
            <pre className="max-h-72 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-200">
              {JSON.stringify(value, null, 2)}
            </pre>
            <button
              type="button"
              className="action min-h-9 border border-zinc-700 px-3 text-xs text-emerald-300"
              onClick={onSwitchToCode}
            >
              <Code2 size={15} />
              在 JSON 中编辑
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
