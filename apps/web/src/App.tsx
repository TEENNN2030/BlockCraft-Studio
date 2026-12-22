import {
  TARGET_BEDROCK_VERSION,
  type VfsSnapshot,
  completeSinglePack,
  importMcaddon,
  isItemFilePath,
  readProjectSettings,
} from "@mc-studio/bedrock";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  CircleUserRound,
  Download,
  Moon,
  Package,
  Redo2,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AccountPanel } from "./components/AccountPanel.js";
import { BackupButton } from "./components/BackupButton.js";
import {
  LeavePrompt,
  LocalChanges,
  RecoveredEditor,
  RecoveryBar,
} from "./components/DataSafety.js";
import { HistoryPanel } from "./components/HistoryPanel.js";
import { Panel } from "./components/Panel.js";
import { ProjectOverview } from "./components/ProjectOverview.js";
import { ProjectPanel } from "./components/ProjectPanel.js";
import { SnapshotDiff, changedPaths } from "./components/SnapshotDiff.js";
import { ValidationPanel } from "./components/ValidationPanel.js";
import { MobileNavigation, Sidebar } from "./components/WorkspaceNavigation.js";
import { type EditorDraft, type ProjectBackup, decodeBackup } from "./store/backup.js";
import { guardDraft, useDraftStore } from "./store/editorDraft.js";
import { flushProject, saveConflictCopy, useProjectStore } from "./store/projectStore.js";
import { toggleTheme, useTheme } from "./theme.js";
import { type Section, type WorkspaceId, modules } from "./workspace.js";

type Tool = "ai" | "validation" | "projects" | "new" | "account" | "export" | "history";

export function App() {
  const {
    projectName,
    namespace,
    snapshot,
    validation,
    applySnapshot,
    initProject,
    projectId,
    undo,
    redo,
    past,
    future,
    saveStatus,
    user,
    saveError,
    conflict,
    exportArchive,
    outdated,
  } = useProjectStore();
  const hasDraft = useDraftStore((s) => !!s.active);
  const generation = useProjectStore((s) => s.loadGeneration);
  const [recovered, setRecovered] = useState<EditorDraft>();
  const [importing, setImporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const theme = useTheme();

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [proposal, setProposal] = useState<{
    projectId: string;
    base: VfsSnapshot;
    result: VfsSnapshot;
    paths: string[];
  }>();
  const preview = proposal?.projectId === projectId ? proposal : undefined;
  const stale = preview && preview.base !== snapshot;
  const requestId = useRef(0);

  const [tool, setTool] = useState<Tool | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    function historyKey(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        useDraftStore.getState().active ||
        document.querySelector("dialog[open]")
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("[data-pixel-editor]") &&
        (target.closest("canvas") || !target.closest("input,textarea,[contenteditable=true]"))
      )
        return;
      if (
        target instanceof HTMLElement &&
        target.closest("input,textarea,[contenteditable=true]") &&
        !target.closest("[data-project-editor]")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (key === "y" || event.shiftKey) redo();
      else undo();
    }
    window.addEventListener("keydown", historyKey, true);
    return () => window.removeEventListener("keydown", historyKey, true);
  }, [undo, redo]);
  const [page, setPage] = useState<{ id: WorkspaceId; section: Section }>({
    id: "overview",
    section: "list",
  });
  const active = modules.find((entry) => entry.id === page.id);
  const paths = useMemo(() => {
    const all = Object.keys(snapshot.files).sort();
    return active ? all.filter(active.matches) : all;
  }, [snapshot, active]);
  function navigate(id: WorkspaceId, section: Section = "list") {
    setPage({ id, section });
  }
  function guardedNavigation(id: WorkspaceId, section: Section = "list") {
    guardDraft(() => navigate(id, section));
  }
  async function restoreBackup(backup: ProjectBackup) {
    await useProjectStore.getState().importBackup(backup.project);
    openProject(false);
    setRecovered(backup.draft);
  }
  function closeTool() {
    setTool(null);
  }
  function openProject(resume: boolean) {
    closeTool();
    requestId.current++;
    setAiBusy(false);
    setProposal(undefined);
    setAiStatus(null);
    setAiPrompt("");
    const path = useProjectStore.getState().selectedPath;
    if (!resume || !path) navigate("overview");
    else if (isItemFilePath(path)) navigate("items", "edit");
    else navigate(String(path).startsWith("RP/") ? "resources" : "files", "edit");
  }
  function handleExport() {
    if (!useProjectStore.getState().validation.valid) {
      setTool("export");
      return;
    }
    const bytes = exportArchive();
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${namespace}.mcaddon`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setImporting(true);
    try {
      if (/\.bcstudio$/i.test(file.name)) {
        await restoreBackup(await decodeBackup(file));
        return;
      }
      const vfs = importMcaddon(new Uint8Array(await file.arrayBuffer()));
      const settings = readProjectSettings(vfs);
      if (!vfs.has("BP/manifest.json") || !vfs.has("RP/manifest.json")) {
        const missing = vfs.has("BP/manifest.json") ? "资源包" : "行为包";
        if (
          !window.confirm(
            "仅检测到一个包。是否在新项目中补齐" + missing + "并关联两个包？原文件不会修改。",
          )
        )
          return;
        completeSinglePack(vfs, settings);
      }
      await initProject(settings, vfs);
      openProject(false);
    } catch (err) {
      setNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
    }
  }

  async function handleAiSubmit(e: FormEvent) {
    e.preventDefault();
    if (!aiPrompt.trim() || aiBusy) return;
    const id = ++requestId.current;
    setAiBusy(true);
    setAiStatus("AI 处理中...");
    try {
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt.trim(), snapshot }),
      });
      const data = (await res.json()) as {
        reply?: string;
        snapshot?: VfsSnapshot;
        error?: string;
      };
      if (id !== requestId.current || useProjectStore.getState().projectId !== projectId) return;
      if (!res.ok || data.error) {
        setAiStatus(`请求失败：${data.error ?? res.statusText}`);
        return;
      }
      const paths = data.snapshot ? changedPaths(snapshot, data.snapshot) : [];
      if (data.snapshot && paths.length) {
        setProposal({ projectId, base: snapshot, result: data.snapshot, paths });
        setAiStatus(data.reply || "已生成修改建议。");
      } else {
        setAiStatus(data.reply || "未生成文件变动。");
      }
    } catch (err) {
      if (id === requestId.current)
        setAiStatus(`网络错误：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (id === requestId.current) setAiBusy(false);
    }
  }

  const validationButton = (
    <button
      type="button"
      className={`action ml-auto min-h-9 px-1 text-xs md:ml-0 ${!validation.valid ? "text-red-300" : validation.issues.length ? "text-amber-300" : "text-emerald-400"}`}
      onClick={() => guardDraft(() => setTool("validation"))}
    >
      {!validation.issues.length ? (
        <>
          <CheckCircle2 size={15} />
          {validation.unchecked.length ? "部分校验" : "校验通过"}
        </>
      ) : (
        <>
          <AlertCircle size={15} />
          {validation.issues.length} 个
          {validation.counts.error ? "问题" : validation.counts.warning ? "警告及提示" : "提示"}
        </>
      )}
    </button>
  );
  const transfers = (close: () => void) => (
    <>
      <BackupButton />
      <button
        type="button"
        className="action"
        title="导入游戏包或恢复 .bcstudio 工程备份（新建副本）"
        onClick={() => {
          close();
          guardDraft(() => fileInputRef.current?.click());
        }}
      >
        <Upload size={17} />
        导入包
      </button>
      <button
        type="button"
        className="action ghost-outline"
        onClick={() => {
          close();
          guardDraft(() => {
            const { counts } = useProjectStore.getState().validation;
            if (counts.error || counts.warning) setTool("export");
            else handleExport();
          });
        }}
      >
        <Download size={17} />
        导出<span className="hidden lg:inline">.mcaddon</span>
      </button>
    </>
  );

  return (
    <div className="studio">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mcaddon,.mcpack,.zip,.bcstudio"
        className="hidden"
        onChange={handleImportChange}
      />
      <header className="studio-header">
        <div className="mr-2 flex min-w-0 items-center gap-2 px-2 md:mr-4 md:px-0">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-emerald-500/20 to-emerald-500/5 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.25)]">
            <svg width="20" height="22" viewBox="0 0 26 28" aria-hidden="true" className="shrink-0">
              <path fill="#4cdca6" d="M13 0 26 7 13 14 0 7Z" />
              <path fill="#13885e" d="M0 7 13 14V28L0 21Z" />
              <path fill="#0eb47b" d="M26 7 13 14V28L26 21Z" />
              <path fill="#fff" d="m6 7 7-3.7L20 7l-7 3.7Z" opacity=".7" />
            </svg>
          </span>
          <strong className="hidden whitespace-nowrap font-semibold text-base tracking-tight lg:block">
            MC Addon <span className="text-emerald-400">Studio</span>
          </strong>
          <button
            type="button"
            className="flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-left transition-colors hover:bg-ink/7 lg:ml-3 lg:px-3"
            aria-label="项目管理"
            title="项目管理"
            onClick={() => guardDraft(() => setTool("projects"))}
          >
            <span className="min-w-0">
              <strong className="block truncate text-zinc-200">{projectName}</strong>
              <span
                className={`block truncate text-[11px] ${saveStatus === "error" ? "text-red-300" : "text-zinc-400"}`}
              >
                {saveStatus === "error"
                  ? conflict
                    ? "版本冲突"
                    : "保存失败"
                  : hasDraft
                    ? "有未保存的修改"
                    : outdated
                      ? "其他窗口已更新"
                      : saveStatus === "pending"
                        ? user
                          ? "正在同步云端…"
                          : "正在保存到本机…"
                        : user
                          ? "已保存到云端"
                          : "已保存到本机"}
              </span>
            </span>
            <ChevronDown className="shrink-0 text-zinc-400" size={15} />
          </button>
        </div>
        <button
          type="button"
          className="action px-2 text-xs"
          aria-label={user ? "账号与云端" : "登录"}
          title={user?.username ?? "登录"}
          onClick={() => guardDraft(() => setTool("account"))}
        >
          <CircleUserRound size={17} className={user ? "text-emerald-300" : ""} />
          {user ? (
            <span className="hidden max-w-24 truncate lg:block">{user.username}</span>
          ) : (
            "登录"
          )}
        </button>
        <div className="flex shrink-0">
          <button
            type="button"
            className="action px-2 disabled:opacity-30"
            title="撤销 (Ctrl+Z)"
            aria-label="撤销"
            onClick={undo}
            disabled={hasDraft || !past.length}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="action px-2 disabled:opacity-30"
            title="重做 (Ctrl+Y)"
            aria-label="重做"
            onClick={redo}
            disabled={hasDraft || !future.length}
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="action hidden px-2 md:inline-flex"
            title={theme === "dark" ? "切换为白色背景" : "切换为黑色背景"}
            aria-label={theme === "dark" ? "切换为白色背景" : "切换为黑色背景"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        <button
          type="button"
          className="action ml-auto hidden md:inline-flex"
          onClick={() => guardDraft(() => setTool("ai"))}
        >
          <Sparkles size={17} className="text-emerald-400" />
          {aiBusy ? "生成中…" : preview ? "AI 待确认" : "AI 助手"}
        </button>
        <div className="hidden items-center gap-2 md:flex">{transfers(closeTool)}</div>
        <div className="ml-auto shrink-0 md:hidden">{validationButton}</div>
      </header>
      <RecoveryBar restore={restoreBackup} />
      {outdated && saveStatus === "saved" && (
        <div className="flex flex-wrap items-center justify-center bg-amber-950 px-2 text-xs text-amber-200">
          其他窗口已更新此项目，继续编辑可能产生冲突。
          <LocalChanges />
        </div>
      )}
      {saveStatus === "error" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-center gap-2 border-b border-red-500/25 bg-red-950/70 px-3 text-xs text-red-200 backdrop-blur-sm"
        >
          {saveError}
          <BackupButton />
          {conflict && !user && <LocalChanges />}
          <button
            className="action"
            type="button"
            onClick={() =>
              guardDraft(
                () => void (conflict ? saveConflictCopy() : flushProject()).catch(() => {}),
              )
            }
          >
            {conflict ? "另存副本" : "重试"}
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          active={active}
          navigate={guardedNavigation}
          focused={
            page.section !== "list" || active?.group === "resources" || active?.group === "tools"
          }
        />
        <main
          key={`${projectId}:${generation}`}
          className="flex min-w-0 flex-1"
          data-project-editor={
            active &&
            (active.group !== "content" || page.section === "code" || page.section === "edit")
              ? true
              : undefined
          }
        >
          {active ? (
            <active.View
              key={active.id}
              module={active}
              paths={paths}
              section={page.section}
              navigate={navigate}
            />
          ) : (
            <ProjectOverview
              paths={paths}
              navigate={navigate}
              onProjects={() => setTool("projects")}
              onNew={() => setTool("new")}
              onResume={() => openProject(true)}
            />
          )}
        </main>
      </div>
      <footer className="studio-footer studio-footer-bar">
        <Package size={15} className="text-emerald-400/80" />
        <span className="truncate font-mono text-[11px]">{namespace}</span>
        <span className="chip ml-auto shrink-0">Bedrock {TARGET_BEDROCK_VERSION}</span>
        {validationButton}
      </footer>
      <MobileNavigation
        active={active}
        navigate={guardedNavigation}
        aiBusy={aiBusy}
        aiPending={!!preview}
        onAssistant={() => guardDraft(() => setTool("ai"))}
        transfers={transfers}
        appearance={
          <button
            type="button"
            className="action justify-start"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "切换为白色背景" : "切换为黑色背景"}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            {theme === "dark" ? "白色背景" : "黑色背景"}
          </button>
        }
      />
      {(tool === "projects" || tool === "new") && (
        <ProjectPanel
          initial={tool}
          onClose={closeTool}
          onOpen={openProject}
          onHistory={() => setTool("history")}
        />
      )}
      {tool === "history" && (
        <HistoryPanel key={projectId} onClose={closeTool} onRestore={() => openProject(false)} />
      )}
      {tool === "account" && <AccountPanel onClose={closeTool} />}
      {importing && (
        <Panel title="正在打开工程…" layout="confirm" onClose={() => {}}>
          <p className="p-4">正在读取文件并保存当前项目。</p>
        </Panel>
      )}
      {recovered && <RecoveredEditor draft={recovered} close={() => setRecovered(undefined)} />}
      <LeavePrompt />
      {notice && (
        <Panel layout="confirm" title="导入包" onClose={() => setNotice("")}>
          <p role="alert" className="break-words p-5 text-red-300">
            {notice}
          </p>
        </Panel>
      )}
      {tool === "ai" && preview && (
        <Panel layout="picker" title="AI 修改预览" onClose={closeTool}>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <p className="whitespace-pre-wrap text-zinc-300 [overflow-wrap:anywhere]">{aiStatus}</p>
            <SnapshotDiff before={preview.base} after={preview.result} paths={preview.paths} />
          </div>
          <div className="shrink-0 space-y-3 border-t border-ink/8 p-4">
            {stale ? (
              <p role="alert" className="text-amber-300">
                发送后项目已有修改。为保留你的编辑，请放弃此建议，再用原需求重新生成。
              </p>
            ) : (
              <p className="text-xs text-zinc-400">
                尚未写入项目。确认后将一次应用全部变动，可撤销。
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="action"
                onClick={() => {
                  setProposal(undefined);
                  setAiStatus("已放弃建议，项目未更改。");
                }}
              >
                放弃建议
              </button>
              <button
                type="button"
                className="action primary"
                disabled={stale}
                onClick={() => {
                  const current = useProjectStore.getState();
                  if (current.projectId !== preview.projectId || current.snapshot !== preview.base)
                    return;
                  applySnapshot(preview.result);
                  setProposal(undefined);
                  setAiPrompt("");
                  setAiStatus(`已应用 ${preview.paths.length} 个文件的变动。`);
                  closeTool();
                }}
              >
                确认应用
              </button>
            </div>
          </div>
        </Panel>
      )}
      {tool === "ai" && !preview && (
        <Panel title="AI 助手" onClose={closeTool}>
          <div
            className="min-h-0 flex-1 overflow-y-auto break-words whitespace-pre-wrap p-5 leading-relaxed text-zinc-300"
            aria-live="polite"
          >
            {aiStatus || "你想创建什么物品，或调整哪些属性？"}
          </div>
          <form onSubmit={handleAiSubmit} className="space-y-3 border-t border-ink/8 p-4">
            <textarea
              aria-label="发送给 AI 的需求"
              rows={4}
              disabled={aiBusy}
              className="control block w-full resize-none"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="例如，做一把攻击力 15、耐久 2000 的火焰长剑"
            />
            <button
              type="submit"
              disabled={aiBusy || !aiPrompt.trim()}
              className="action primary w-full"
            >
              <Sparkles size={16} />
              {aiBusy ? "生成中…" : "发送"}
            </button>
          </form>
        </Panel>
      )}
      {(tool === "validation" || tool === "export") && (
        <ValidationPanel
          onClose={closeTool}
          onLocate={() => {
            closeTool();
            navigate("files", "edit");
          }}
          onExport={
            tool === "export"
              ? () => {
                  closeTool();
                  handleExport();
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
