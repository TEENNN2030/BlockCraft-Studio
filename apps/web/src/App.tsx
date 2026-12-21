import {
  TARGET_BEDROCK_VERSION,
  type ValidationResult,
  type VfsSnapshot,
  VirtualFileSystem,
  completeSinglePack,
  exportMcaddon,
  importMcaddon,
  isItemFilePath,
  isRecipeFilePath,
  readProjectSettings,
} from "@mc-studio/bedrock";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  Package,
  Redo2,
  Sparkles,
  Undo2,
  Upload,
  CircleUserRound,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Panel } from "./components/Panel.js";
import { ValidationPanel } from "./components/ValidationPanel.js";
import { HistoryPanel } from "./components/HistoryPanel.js";
import { SnapshotDiff, changedPaths } from "./components/SnapshotDiff.js";
import { ProjectOverview } from "./components/ProjectOverview.js";
import { ProjectPanel } from "./components/ProjectPanel.js";
import { AccountPanel } from "./components/AccountPanel.js";
import { MobileNavigation, Sidebar } from "./components/WorkspaceNavigation.js";
import { flushProject, saveConflictCopy, useProjectStore } from "./store/projectStore.js";
import { checkProjectForExport } from "./store/exportGuard.js";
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
  } = useProjectStore();

  const fileInputRef = useRef<HTMLInputElement>(null);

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
  const [exportCheck, setExportCheck] = useState<ValidationResult | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    function historyKey(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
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
  function closeTool() {
    setTool(null);
    setExportCheck(null);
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
    else if (isRecipeFilePath(path)) navigate("recipes", "edit");
    else navigate(String(path).startsWith("RP/") ? "resources" : "files", "edit");
  }
  function downloadArchive(bytes: Uint8Array, projectNamespace: string) {
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${projectNamespace}.mcaddon`;
    a.click();
    URL.revokeObjectURL(url);
  }
  function startExport() {
    // Always validate the latest snapshot from scratch instead of trusting the
    // validation state rendered by an earlier edit.
    const state = useProjectStore.getState();
    const { result, decision } = checkProjectForExport(state.snapshot);
    if (decision.needsConfirmation || !decision.allowed) {
      setExportCheck(result);
      setTool("export");
      return;
    }
    downloadArchive(exportMcaddon(VirtualFileSystem.fromSnapshot(state.snapshot)), state.namespace);
  }
  function confirmExport() {
    // Re-check right before writing the archive so errors added while the panel
    // was open can never slip through.
    const state = useProjectStore.getState();
    const { result, decision } = checkProjectForExport(state.snapshot);
    if (!decision.allowed) {
      setExportCheck(result);
      return;
    }
    downloadArchive(exportMcaddon(VirtualFileSystem.fromSnapshot(state.snapshot)), state.namespace);
    closeTool();
  }

  async function handleImportChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const vfs = importMcaddon(new Uint8Array(await file.arrayBuffer()));
      const settings = readProjectSettings(vfs);
      if (!vfs.has("BP/manifest.json") || !vfs.has("RP/manifest.json")) {
        const missing = vfs.has("BP/manifest.json") ? "资源包" : "行为包";
        if (
          !window.confirm(
            `仅检测到一个包。是否在新项目中补齐${missing}并关联两个包？原文件不会修改。`,
          )
        )
          return;
        completeSinglePack(vfs, settings);
      }
      await initProject(settings, vfs);
      openProject(false);
    } catch (err) {
      setNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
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

  const errorCount = validation.counts.error;
  const warningCount = validation.counts.warning;
  const validationButton = (
    <button
      type="button"
      className={`action ml-auto min-h-9 px-1 text-xs md:ml-0 ${errorCount > 0 ? "text-red-300" : warningCount > 0 ? "text-amber-300" : "text-emerald-400"}`}
      onClick={() => setTool("validation")}
    >
      {errorCount === 0 && warningCount === 0 ? (
        <>
          <CheckCircle2 size={15} />
          校验通过
        </>
      ) : (
        <>
          <AlertCircle size={15} />
          {errorCount > 0 ? `${errorCount} 个错误` : `${warningCount} 个警告`}
        </>
      )}
    </button>
  );
  const transfers = (close: () => void) => (
    <>
      <button
        type="button"
        className="action"
        onClick={() => {
          close();
          fileInputRef.current?.click();
        }}
      >
        <Upload size={17} />
        导入包
      </button>
      <button
        type="button"
        className="action border border-zinc-700"
        onClick={() => {
          close();
          startExport();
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
        accept=".mcaddon,.mcpack,.zip"
        className="hidden"
        onChange={handleImportChange}
      />
      <header className="flex shrink-0 items-center gap-1 border-b border-zinc-800 bg-zinc-900 px-2 py-1.5 md:gap-2 md:px-5 md:py-2.5">
        <div className="mr-2 flex min-w-0 items-center gap-2 px-2 md:mr-4 md:px-0">
          <svg width="26" height="28" viewBox="0 0 26 28" aria-hidden="true" className="shrink-0">
            <path fill="#4cdca6" d="M13 0 26 7 13 14 0 7Z" />
            <path fill="#13885e" d="M0 7 13 14V28L0 21Z" />
            <path fill="#0eb47b" d="M26 7 13 14V28L26 21Z" />
            <path fill="#fff" d="m6 7 7-3.7L20 7l-7 3.7Z" opacity=".7" />
          </svg>
          <strong className="hidden whitespace-nowrap font-semibold text-base tracking-tight lg:block">
            MC Addon Studio
          </strong>
          <button
            type="button"
            className="flex min-w-0 items-center gap-1 rounded-lg px-1 py-1 text-left hover:bg-zinc-800 lg:ml-3 lg:px-3"
            aria-label="项目管理"
            title="项目管理"
            onClick={() => setTool("projects")}
          >
            <span className="min-w-0">
              <strong className="block truncate text-zinc-200">{projectName}</strong>
              <span
                className={`block truncate text-[11px] ${saveStatus === "error" ? "text-red-300" : "text-zinc-400"}`}
              >
                {saveStatus === "saved"
                  ? user
                    ? "已保存到云端"
                    : "已保存到本机"
                  : saveStatus === "pending"
                    ? "保存中…"
                    : "保存失败"}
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
          onClick={() => setTool("account")}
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
            disabled={!past.length}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="action px-2 disabled:opacity-30"
            title="重做 (Ctrl+Y)"
            aria-label="重做"
            onClick={redo}
            disabled={!future.length}
          >
            <Redo2 size={17} />
          </button>
        </div>

        <button
          type="button"
          className="action ml-auto hidden md:inline-flex"
          onClick={() => setTool("ai")}
        >
          <Sparkles size={17} className="text-emerald-400" />
          {aiBusy ? "生成中…" : preview ? "AI 待确认" : "AI 助手"}
        </button>
        <div className="hidden items-center gap-2 md:flex">{transfers(closeTool)}</div>
        <div className="ml-auto shrink-0 md:hidden">{validationButton}</div>
      </header>
      {saveStatus === "error" && (
        <div
          role="alert"
          className="flex items-center justify-center gap-2 bg-red-950 px-3 text-xs text-red-200"
        >
          {saveError}
          <button
            className="action"
            type="button"
            onClick={() => void (conflict ? saveConflictCopy() : flushProject()).catch(() => {})}
          >
            {conflict ? "另存副本" : "重试"}
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          active={active}
          navigate={navigate}
          focused={
            page.section !== "list" || active?.group === "resources" || active?.group === "tools"
          }
        />
        <main
          key={projectId}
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
      <footer className="studio-footer hidden shrink-0 items-center gap-3 border-t border-zinc-800 bg-zinc-900 px-4 text-xs text-zinc-400 md:flex">
        <Package size={15} />
        <span className="truncate">{namespace}</span>
        <span className="ml-auto shrink-0">Bedrock {TARGET_BEDROCK_VERSION}</span>
        {validationButton}
      </footer>
      <MobileNavigation
        active={active}
        navigate={navigate}
        aiBusy={aiBusy}
        aiPending={!!preview}
        onAssistant={() => setTool("ai")}
        transfers={transfers}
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
          <div className="shrink-0 space-y-3 border-t border-zinc-800 p-4">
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
          <form onSubmit={handleAiSubmit} className="space-y-3 border-t border-zinc-800 p-4">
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
          result={tool === "export" ? (exportCheck ?? undefined) : undefined}
          onClose={closeTool}
          onLocate={() => {
            closeTool();
            navigate("files", "edit");
          }}
          onExport={tool === "export" ? confirmExport : undefined}
        />
      )}
    </div>
  );
}
