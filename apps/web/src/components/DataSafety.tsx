import { readRecipe } from "@mc-studio/bedrock";
import { useEffect, useState } from "react";
import { type EditorDraft, type ProjectBackup, normalizeRecipe } from "../store/backup.js";
import { guardDraft, resolveLeave, useDraftStore } from "../store/editorDraft.js";
import { type ProjectData, readProject } from "../store/projectDatabase.js";
import { useProjectStore } from "../store/projectStore.js";
import { type Checkpoint, checkpoint, listCheckpoints, readCheckpoint } from "../store/recovery.js";
import { BackupButton } from "./BackupButton.js";
import { CreateItemView } from "./CreateItemView.js";
import { Panel } from "./Panel.js";
import { PixelEditor } from "./PixelEditor.js";
import { ProjectPanel } from "./ProjectPanel.js";
import { RecipeEditor } from "./RecipeEditor.js";
import { SnapshotDiff, changedPaths } from "./SnapshotDiff.js";

export function LeavePrompt() {
  const pending = useDraftStore((s) => s.continuation);
  const active = useDraftStore((s) => s.active);
  if (!pending || !active) return null;
  return (
    <Panel title="有未保存的修改" layout="confirm" onClose={() => resolveLeave("stay")}>
      <div className="space-y-4 p-4">
        <p>当前草稿还没有写入项目。放弃后会清除本窗口的临时草稿。</p>
        <div className="flex flex-wrap justify-end gap-2">
          <BackupButton />
          <button className="action" type="button" onClick={() => resolveLeave("stay")}>
            继续编辑
          </button>
          <button className="action danger" type="button" onClick={() => resolveLeave("discard")}>
            放弃修改
          </button>
          {active.save && (
            <button className="action primary" type="button" onClick={() => resolveLeave("save")}>
              保存并继续
            </button>
          )}
        </div>
      </div>
    </Panel>
  );
}

export function RecoveredEditor({ draft, close }: { draft: EditorDraft; close: () => void }) {
  const files = useProjectStore((s) => s.snapshot.files);
  if (draft.kind === "project") {
    return (
      <ProjectPanel
        initial={draft.mode}
        recovered={draft}
        onOpen={close}
        onClose={close}
        onHistory={close}
      />
    );
  }
  if (draft.kind === "texture") {
    return (
      <PixelEditor
        path={draft.path}
        itemPath={draft.itemPath}
        recovered={draft}
        onClose={close}
        onSaved={close}
      />
    );
  }
  if (draft.kind === "recipe") {
    const entry = draft.path ? files[draft.path] : undefined;
    return (
      <RecipeEditor
        path={draft.path}
        recovered={draft.recipe}
        initial={entry?.kind === "text" ? readRecipe(entry.content) : undefined}
        onClose={close}
        onSaved={close}
      />
    );
  }
  return (
    <Panel layout="editor" title="恢复新物品草稿" onClose={() => guardDraft(close)}>
      <CreateItemView recovered={draft} onCreated={close} onBack={close} />
    </Panel>
  );
}

export function RecoveryBar({ restore }: { restore: (backup: ProjectBackup) => Promise<void> }) {
  const owner = useProjectStore((s) => s.user?.id ?? "guest");
  const error = useDraftStore((s) => s.recoveryError);
  const [records, setRecords] = useState<Checkpoint[]>([]);
  const [show, setShow] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void listCheckpoints(owner).then(setRecords, () =>
      useDraftStore.setState({ recoveryError: true }),
    );
  }, [owner]);
  async function choose(id: string, remove: boolean) {
    setBusy(true);
    try {
      if (remove) {
        if (!window.confirm("永久移除此临时草稿？不会删除已保存的项目。")) return;
        await checkpoint(owner, undefined, id);
      } else {
        const backup = await readCheckpoint(owner, id);
        if (backup.draft?.kind === "recipe")
          backup.draft.recipe = normalizeRecipe(backup.draft.recipe);
        await restore(backup);
        setShow(false);
        setHidden(true);
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "恢复失败，草稿仍然保留。");
    } finally {
      setBusy(false);
      void listCheckpoints(owner).then(setRecords, () =>
        useDraftStore.setState({ recoveryError: true }),
      );
    }
  }
  if (error)
    return (
      <div role="alert" className="bg-red-950 px-3 text-xs text-red-200">
        本机应急草稿不可用，请及时备份工程。
        <BackupButton />
      </div>
    );
  if (!records.length || hidden) return null;
  return (
    <div className="flex flex-wrap items-center justify-center bg-amber-950 px-2 text-xs text-amber-200">
      发现本机临时草稿（{records.length}）
      <button className="action" type="button" onClick={() => guardDraft(() => setShow(true))}>
        查看草稿
      </button>
      <button className="action" type="button" onClick={() => setHidden(true)}>
        稍后
      </button>
      {show && (
        <Panel
          title="恢复临时草稿"
          layout="picker"
          onClose={() => {
            if (!busy) setShow(false);
          }}
        >
          <div className="space-y-3 p-4">
            <p>
              包含异常关闭或其他窗口尚未保存的修改。恢复会新建项目，不覆盖原件。确认副本已保存后，可在这里移除旧草稿。
            </p>
            {records.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-2"
              >
                <span className="min-w-0 flex-1 break-all">
                  {r.name}
                  <br />
                  {new Date(r.time).toLocaleString("zh-CN")}
                </span>
                <button
                  className="action"
                  disabled={busy}
                  type="button"
                  onClick={() => void choose(r.id, true)}
                >
                  移除
                </button>
                <button
                  className="action primary"
                  disabled={busy}
                  type="button"
                  onClick={() => void choose(r.id, false)}
                >
                  恢复为副本
                </button>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

export function LocalChanges() {
  const { projectId, snapshot } = useProjectStore();
  const [latest, setLatest] = useState<ProjectData>();
  async function inspect() {
    try {
      setLatest(await readProject(projectId));
    } catch {
      window.alert("无法读取本机版本，请先备份当前工程。");
    }
  }
  return (
    <>
      <button type="button" className="action" onClick={() => void inspect()}>
        查看差异
      </button>
      <button
        type="button"
        className="action"
        onClick={() =>
          guardDraft(() => {
            if (window.confirm("放弃当前窗口未保存的项目修改，重新载入此项目最新的本机版本？")) {
              void useProjectStore
                .getState()
                .reloadLocal()
                .catch(() => window.alert("重新载入失败，请备份后重试。"));
            }
          })
        }
      >
        加载最新版本
      </button>
      {latest && (
        <Panel layout="picker" title="本机版本 → 当前窗口" onClose={() => setLatest(undefined)}>
          <div className="overflow-auto p-4">
            <SnapshotDiff
              before={latest.snapshot}
              after={snapshot}
              paths={changedPaths(latest.snapshot, snapshot)}
            />
          </div>
        </Panel>
      )}
    </>
  );
}
