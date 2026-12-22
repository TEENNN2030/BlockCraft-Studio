import {
  type ResourceImpact,
  type VfsSnapshot,
  VirtualFileSystem,
  validateProject,
} from "@mc-studio/bedrock";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { SnapshotDiff, changedPaths } from "./SnapshotDiff.js";

export interface ChangePlan {
  title: string;
  base: VfsSnapshot;
  result: VfsSnapshot;
  impact?: ResourceImpact;
  selectedPath?: string | null;
  namespace?: string;
  projectName?: string;
}

export function ResourcePreview({
  plan,
  cancel,
  done,
}: { plan: ChangePlan; cancel: () => void; done: () => void }) {
  const { snapshot, validation, namespace, applyResourceChange } = useProjectStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const paths = useMemo(() => changedPaths(plan.base, plan.result), [plan]);
  const check = useMemo(
    () => validateProject(VirtualFileSystem.fromSnapshot(plan.result), plan.namespace ?? namespace),
    [plan, namespace],
  );
  const stale = snapshot !== plan.base;
  const introduced = check.issues.filter(
    (issue) =>
      issue.severity === "error" &&
      !validation.issues.some(
        (old) =>
          old.severity === "error" &&
          old.path === issue.path &&
          old.pointer === issue.pointer &&
          old.message === issue.message,
      ),
  );
  async function confirm() {
    setBusy(true);
    try {
      await applyResourceChange(plan);
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }
  return (
    <Panel
      title={plan.title}
      layout="picker"
      onClose={() => {
        if (!busy) cancel();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        <p className="text-sm">
          {plan.impact && `同步 ${plan.impact.references} 处结构化引用 · `}变更后{" "}
          {check.counts.error} 个错误，{check.counts.warning} 个警告。确认后可一次撤销。
        </p>
        {!!plan.impact?.manual.length && (
          <details open className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">
            <summary>
              以下 {plan.impact.manual.length} 个文件含只读引用或未完整解析，请人工核对
            </summary>
            {plan.impact.manual.map((path) => (
              <p className="mt-1 break-all" key={path}>
                {path}
              </p>
            ))}
          </details>
        )}
        {check.counts.warning > 0 && (
          <details className="rounded-lg border border-ink/10 p-3 text-xs">
            <summary>查看变更后的 {check.counts.warning} 个警告</summary>
            {check.issues
              .filter((issue) => issue.severity === "warning")
              .map((issue) => (
                <p
                  className="mt-2 break-all"
                  key={`${issue.path}:${issue.pointer}:${issue.message}`}
                >
                  {issue.path} · {issue.message}
                </p>
              ))}
          </details>
        )}
        {!!introduced.length && (
          <div role="alert" className="space-y-1 break-all text-sm text-red-300">
            <strong>操作会新增错误，已阻止提交。</strong>
            {introduced.map((issue) => (
              <p key={`${issue.path}:${issue.pointer}:${issue.message}`}>
                {issue.path} · {issue.message}
              </p>
            ))}
          </div>
        )}
        <SnapshotDiff before={plan.base} after={plan.result} paths={paths} />
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink/10 p-3">
        {(stale || error) && (
          <span className="mr-auto text-sm text-red-300" role="alert">
            {stale ? "工程已变化，请返回重新预览。" : error}
          </span>
        )}
        <button type="button" disabled={busy} className="action" onClick={cancel}>
          返回修改
        </button>
        <button
          type="button"
          disabled={busy || stale || !!introduced.length || (!paths.length && !plan.namespace)}
          className="action primary"
          onClick={() => void confirm()}
        >
          {busy ? "保存历史版本…" : "确认应用变更"}
        </button>
      </div>
    </Panel>
  );
}
