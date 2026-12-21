import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { MonacoModule } from "./monaco/loader.js";
import { loadMonacoEditorModule } from "./monaco/loader.js";
import { inferLanguage } from "./monaco/model.js";

const compactScreen = window.matchMedia("(max-width: 767px)");
function subscribeScreen(listener: () => void) {
  compactScreen.addEventListener("change", listener);
  return () => compactScreen.removeEventListener("change", listener);
}

/** Local Monaco is code-split: it is only fetched when a desktop user opens a text file. */
type MonacoComponent = MonacoModule["MonacoCodeEditor"];
const LOAD_TIMEOUT_MS = 20000;

export function FileContent() {
  const { snapshot, selectedPath, projectId, updateTextFile, focusRange } = useProjectStore();
  const compact = useSyncExternalStore(subscribeScreen, () => compactScreen.matches);
  const entry = selectedPath ? snapshot.files[selectedPath] : undefined;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [Monaco, setMonaco] = useState<MonacoComponent | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const needsMonaco = Boolean(selectedPath && entry?.kind === "text") && !compact;

  useEffect(() => {
    if (!needsMonaco || Monaco) return;
    let cancelled = false;
    setLoadError("");
    const timer = window.setTimeout(() => {
      if (!cancelled) setLoadError("代码编辑器加载超时（超过 20 秒）。");
    }, LOAD_TIMEOUT_MS);
    loadMonacoEditorModule(attempt)
      .then((module) => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setMonaco(() => module.MonacoCodeEditor);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setLoadError(error instanceof Error && error.message ? error.message : "无法加载代码编辑器模块。");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsMonaco, Monaco, attempt]);

  useEffect(() => {
    const input = textarea.current;
    if (!focusRange || !compact || !input) return;
    input.focus();
    input.setSelectionRange(focusRange.start, focusRange.end);
    const line = input.value.slice(0, focusRange.start).split("\n").length - 1;
    input.scrollTop =
      line * Number.parseFloat(getComputedStyle(input).lineHeight) - input.clientHeight / 2;
    useProjectStore.setState({ focusRange: undefined });
  }, [focusRange, compact]);

  if (selectedPath && entry?.kind === "text") {
    if (compact) {
      return (
        <textarea
          ref={textarea}
          aria-label={selectedPath}
          className="block h-full w-full resize-none bg-zinc-950 p-4 font-mono leading-relaxed text-zinc-200"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={entry.content}
          onChange={(event) => updateTextFile(selectedPath, event.target.value)}
        />
      );
    }
    if (loadError) {
      return (
        <div className="grid h-full place-items-center p-6" data-monaco-load-error>
          <div className="surface max-w-md space-y-3 p-5" role="alert">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <AlertTriangle size={16} />
              代码编辑器加载失败
            </h2>
            <p className="text-xs leading-5 text-zinc-300 [overflow-wrap:anywhere]">
              {loadError}
            </p>
            <p className="text-xs leading-5 text-zinc-400">
              文件内容未受影响。可以重试加载；如果仍然失败，请刷新页面（项目已自动保存）。
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="action primary"
                onClick={() => {
                  setLoadError("");
                  setAttempt((value) => value + 1);
                }}
              >
                <RotateCcw size={15} />
                重试加载
              </button>
              <button
                type="button"
                className="action border border-zinc-700"
                onClick={() => window.location.reload()}
              >
                刷新页面
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (!Monaco) {
      return (
        <div
          className="grid h-full place-items-center text-xs text-zinc-500"
          data-monaco-loading
        >
          正在加载本地代码编辑器…
        </div>
      );
    }
    return (
      <Monaco
        value={entry.content}
        path={selectedPath}
        projectId={projectId}
        language={inferLanguage(selectedPath)}
        focusRange={focusRange}
        onChange={(content) => updateTextFile(selectedPath, content)}
        onFocusRangeHandled={() => useProjectStore.setState({ focusRange: undefined })}
      />
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-zinc-400">
      {entry?.kind === "binary" && selectedPath && /\.png$/i.test(selectedPath) ? (
        <img
          src={`data:image/png;base64,${entry.base64}`}
          alt={selectedPath}
          className="size-40 border border-zinc-800 bg-zinc-900 object-contain [image-rendering:pixelated]"
        />
      ) : selectedPath ? (
        "暂不支持预览此文件"
      ) : (
        "选择文件以查看或编辑"
      )}
    </div>
  );
}
