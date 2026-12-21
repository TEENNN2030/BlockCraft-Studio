import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type HistoryKey, historyLimit, listVersions, readVersion } from "../store/history.js";
import type { ProjectData } from "../store/projectDatabase.js";
import { useProjectStore } from "../store/projectStore.js";
import { Panel } from "./Panel.js";
import { SnapshotDiff, changedPaths } from "./SnapshotDiff.js";

export function HistoryPanel({
  onClose,
  onRestore,
}: { onClose: () => void; onRestore: () => void }) {
  const { user, projectId, projectName, namespace, snapshot, restoreVersion, historyError } =
    useProjectStore();
  const [keys, setKeys] = useState<HistoryKey[]>();
  const [index, setIndex] = useState(0);
  const [version, setVersion] = useState<ProjectData>();
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const paths = useMemo(
    () => (version ? changedPaths(snapshot, version.snapshot) : []),
    [snapshot, version],
  );
  const metadataChanged =
    version && (version.projectName !== projectName || version.namespace !== namespace);
  useEffect(() => {
    let active = true;
    listVersions({ user, projectId }).then(
      (list) => {
        if (active) setKeys(list);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [user, projectId]);
  useEffect(() => {
    const key = keys?.[index];
    if (!key) return;
    let active = true;
    readVersion(key).then(
      (data) => {
        if (active) setVersion(data);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [keys, index]);

  return (
    <Panel title="历史版本" layout="picker" onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        <div>
          <h3 className="break-all font-semibold">{projectName}</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            当前浏览器为此项目保留最近 {historyLimit} 个编辑前的版本。清除网站数据会删除历史记录。
          </p>
        </div>
        {historyError && (
          <p role="alert" className="text-amber-300">
            最近的历史版本保存失败，请检查浏览器存储空间。
          </p>
        )}
        {!!keys?.length && (
          <label className="grid gap-2">
            <span>对比当前项目与以下版本</span>
            <select
              className="control w-full"
              value={index}
              onChange={(event) => {
                setIndex(Number(event.target.value));
                setVersion(undefined);
                setConfirm(false);
                setFailed(false);
              }}
            >
              {keys.map((key, i) => (
                <option key={key[3]} value={i}>
                  {new Date(key[2]).toLocaleString("zh-CN")} ·{" "}
                  {i === 0 ? "最近一次编辑前" : `前 ${i + 1} 版`}
                </option>
              ))}
            </select>
          </label>
        )}
        {failed ? (
          <p role="alert" className="text-red-300">
            读取历史失败，请重新打开历史版本。
          </p>
        ) : keys?.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-zinc-400">
            还没有历史版本。编辑项目后会自动记录。
          </p>
        ) : !version ? (
          <p className="text-zinc-400">正在读取历史版本…</p>
        ) : (
          <>
            {metadataChanged && (
              <p className="break-all rounded-xl bg-zinc-800 p-3 text-sm">
                {projectName} · {namespace} → {version.projectName} · {version.namespace}
              </p>
            )}
            <SnapshotDiff key={index} paths={paths} before={snapshot} after={version.snapshot} />
          </>
        )}
      </div>
      {version && (metadataChanged || !!paths.length) && (
        <div className="shrink-0 border-t border-zinc-800 p-4">
          {confirm && (
            <p role="alert" className="mb-3 text-amber-200">
              将用所选版本替换当前项目，并自动保存到{user ? "云端" : "本机"}。恢复后可撤销。
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="action"
              onClick={() => (confirm ? setConfirm(false) : onClose())}
            >
              取消
            </button>
            <button
              type="button"
              className="action primary"
              onClick={() => {
                if (!confirm) return setConfirm(true);
                restoreVersion(version);
                onRestore();
              }}
            >
              <RotateCcw size={16} />
              {confirm ? "确认恢复" : "恢复此版本"}
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}
