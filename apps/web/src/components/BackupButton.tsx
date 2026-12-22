import { downloadBackup, makeBackup } from "../store/backup.js";
import { useDraftStore } from "../store/editorDraft.js";
import { useProjectStore } from "../store/projectStore.js";

export function BackupButton() {
  function save() {
    const backup = makeBackup(useProjectStore.getState(), useDraftStore.getState().active?.data);
    void downloadBackup(backup).catch(() => window.alert("备份下载失败，请保留当前页面并重试。"));
  }
  return (
    <button
      type="button"
      onClick={save}
      className="action shrink-0 px-2 text-xs"
      title="下载包含草稿的工程备份（.bcstudio），可通过导入包恢复"
    >
      备份工程
    </button>
  );
}
