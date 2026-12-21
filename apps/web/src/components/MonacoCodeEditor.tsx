import { AlertTriangle, Braces, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { editor } from "monaco-editor/editor/editor.api.js";
import { buildModelUri } from "./monaco/model.js";
import {
  MONACO_WORKER_ERROR_EVENT,
  type MonacoWorkerErrorDetail,
  configureJsonLanguage,
  monaco,
  resetJsonWorker,
} from "./monaco/setup.js";

export interface MonacoCodeEditorProps {
  value: string;
  path: string;
  projectId: string;
  language: string;
  focusRange?: { start: number; end: number };
  onChange: (value: string) => void;
  onFocusRangeHandled?: () => void;
}

interface MarkerCounts {
  errors: number;
  warnings: number;
  total: number;
}

const NO_MARKERS: MarkerCounts = { errors: 0, warnings: 0, total: 0 };
const MAX_SAVED_VIEW_STATES = 40;
/** View state (cursor + scroll) kept per project/file across editor unmounts. */
const savedViewStates = new Map<string, editor.ICodeEditorViewState | null>();

function modelKey(projectId: string, path: string): string {
  return `${projectId}\n${path}`;
}

function rememberViewState(key: string, state: editor.ICodeEditorViewState | null): void {
  if (!state) return;
  if (savedViewStates.size >= MAX_SAVED_VIEW_STATES) savedViewStates.clear();
  savedViewStates.set(key, state);
}

function countMarkers(list: editor.IMarker[]): MarkerCounts {  let errors = 0;
  let warnings = 0;
  for (const marker of list) {
    if (marker.severity === monaco.MarkerSeverity.Error) errors += 1;
    else if (marker.severity === monaco.MarkerSeverity.Warning) warnings += 1;
  }
  return { errors, warnings, total: list.length };
}

/**
 * Creates the model for a project file. Monaco's standalone default EOL follows the
 * platform (CRLF on Windows) for single-line text; project files are LF, so single-line
 * or empty files are pinned to LF to keep formatting and exports consistent.
 */
function createFileModel(value: string, language: string, uri: ReturnType<typeof monaco.Uri.parse>) {
  const model = monaco.editor.createModel(value, language, uri);
  if (!value.includes("\r") && model.getEOL() === "\r\n") {
    model.setEOL(monaco.editor.EndOfLineSequence.LF);
  }
  return model;
}

/**
 * React binding for the locally bundled Monaco editor.
 *
 * Owns the editor instance and exactly one text model per open file: switching files
 * disposes the previous model, unmounting disposes both, and external store updates
 * (undo/redo, AI apply, project switch) are applied without echoing back to the store.
 */
export function MonacoCodeEditor({
  value,
  path,
  projectId,
  language,
  focusRange,
  onChange,
  onFocusRangeHandled,
}: MonacoCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<editor.ITextModel | null>(null);
  const keyRef = useRef("");
  const suppressRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onFocusHandledRef = useRef(onFocusRangeHandled);
  onFocusHandledRef.current = onFocusRangeHandled;
  const latestRef = useRef({ value, path, projectId, language });
  latestRef.current = { value, path, projectId, language };

  const [ready, setReady] = useState(false);
  const [markers, setMarkers] = useState<MarkerCounts>(NO_MARKERS);
  const [workerError, setWorkerError] = useState("");
  const [epoch, setEpoch] = useState(0);

  const refreshMarkers = useCallback((model: editor.ITextModel | null) => {
    if (!model) {
      setMarkers(NO_MARKERS);
      return;
    }
    setMarkers(countMarkers(monaco.editor.getModelMarkers({ resource: model.uri })));
  }, []);

  // Create the editor + model. Re-runs only on retry (epoch), which fully disposes and
  // rebuilds the editor and model so a fresh worker can be requested.
  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch is the explicit rebuild trigger; initial values come from latestRef.
  useEffect(() => {
    configureJsonLanguage();
    const container = containerRef.current;
    if (!container) return;
    const current = latestRef.current;
    const key = modelKey(current.projectId, current.path);
    const uri = monaco.Uri.parse(buildModelUri(current.projectId, current.path));
    monaco.editor.getModel(uri)?.dispose();
    const model = createFileModel(current.value, current.language, uri);
    const instance = monaco.editor.create(container, {
      model,
      theme: "vs-dark",
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 14,
      tabSize: 2,
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      ariaLabel: `${current.path} 代码编辑器`,
    });
    editorRef.current = instance;
    modelRef.current = model;
    keyRef.current = key;
    const saved = savedViewStates.get(key);
    if (saved) instance.restoreViewState(saved);
    setReady(true);
    setMarkers(countMarkers(monaco.editor.getModelMarkers({ resource: uri })));

    const contentSub = instance.onDidChangeModelContent(() => {
      if (suppressRef.current) return;
      onChangeRef.current(instance.getValue());
    });
    const markerSub = monaco.editor.onDidChangeMarkers((uris) => {
      const active = modelRef.current;
      if (!active) return;
      if (uris.some((entry) => entry.toString() === active.uri.toString())) {
        setMarkers(countMarkers(monaco.editor.getModelMarkers({ resource: active.uri })));
      }
    });

    return () => {
      contentSub.dispose();
      markerSub.dispose();
      const activeModel = modelRef.current;
      if (activeModel) {
        rememberViewState(keyRef.current, instance.saveViewState());
      }
      editorRef.current = null;
      modelRef.current = null;
      instance.dispose();
      activeModel?.dispose();
      setReady(false);
    };
  }, [epoch]);

  // Switch models when the selected file, project or language changes.
  useEffect(() => {
    const instance = editorRef.current;
    if (!instance) return;
    const key = modelKey(projectId, path);
    if (keyRef.current === key) {
      const active = modelRef.current;
      if (active && language && active.getLanguageId() !== language) {
        monaco.editor.setModelLanguage(active, language);
      }
      return;
    }
    const previous = modelRef.current;
    const previousKey = keyRef.current;
    if (previous) rememberViewState(previousKey, instance.saveViewState());
    const uri = monaco.Uri.parse(buildModelUri(projectId, path));
    monaco.editor.getModel(uri)?.dispose();
    const next = createFileModel(value, language, uri);
    modelRef.current = next;
    keyRef.current = key;
    instance.setModel(next);
    instance.restoreViewState(savedViewStates.get(key) ?? null);
    previous?.dispose();
    refreshMarkers(next);
  }, [path, projectId, language, value, refreshMarkers]);

  // Apply external store changes (undo/redo, AI apply, snapshot restore) to the model.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value is the intended trigger; ready re-runs the sync after the editor is (re)created.
  useEffect(() => {
    const instance = editorRef.current;
    const model = modelRef.current;
    if (!instance || !model) return;
    if (model.getValue() === value) return;
    suppressRef.current = true;
    try {
      instance.executeEdits("studio-external", [
        { range: model.getFullModelRange(), text: value, forceMoveMarkers: true },
      ]);
      instance.pushUndoStop();
    } finally {
      suppressRef.current = false;
    }
    refreshMarkers(model);
  }, [value, ready, refreshMarkers]);

  // Jump to a validation issue location when the store sets a focus range.
  useEffect(() => {
    if (!focusRange || !ready) return;
    const instance = editorRef.current;
    const model = modelRef.current;
    if (!instance || !model) return;
    const max = model.getValueLength();
    const start = model.getPositionAt(Math.max(0, Math.min(focusRange.start, max)));
    const end = model.getPositionAt(Math.max(0, Math.min(focusRange.end, max)));
    instance.setSelection(
      new monaco.Selection(start.lineNumber, start.column, end.lineNumber, end.column),
    );
    instance.revealLineInCenter(start.lineNumber);
    instance.focus();
    onFocusHandledRef.current?.();
  }, [focusRange, ready]);

  // Surface worker script failures instead of silently losing diagnostics/formatting.
  useEffect(() => {
    function onWorkerError(event: Event) {
      const detail = (event as CustomEvent<MonacoWorkerErrorDetail>).detail;
      const label = detail?.label ?? "editor";
      setWorkerError(
        label === "json"
          ? "JSON 语言服务 Worker 加载失败，语法诊断与格式化暂不可用。"
          : "编辑器基础 Worker 加载失败，部分编辑功能可能不可用。",
      );
    }
    window.addEventListener(MONACO_WORKER_ERROR_EVENT, onWorkerError);
    return () => window.removeEventListener(MONACO_WORKER_ERROR_EVENT, onWorkerError);
  }, []);

  const retryWorker = useCallback(() => {
    setWorkerError("");
    resetJsonWorker();
    setEpoch((value) => value + 1);
  }, []);

  const formatDocument = useCallback(async () => {
    const instance = editorRef.current;
    const model = modelRef.current;
    if (!instance || !model) return;
    const action = instance.getAction("editor.action.formatDocument");
    if (!action || !action.isSupported()) return;
    const eol = model.getEOL();
    await action.run();
    // Monaco's standalone JSON formatter always emits CRLF edits; keep the file's own EOL
    // so formatting a LF document does not rewrite every line ending.
    const formatted = model.getValue();
    if (eol === "\n" && formatted.includes("\r\n")) {
      instance.executeEdits("studio-format-eol", [
        { range: model.getFullModelRange(), text: formatted.replace(/\r\n/g, "\n") },
      ]);
      instance.pushUndoStop();
    }
    instance.focus();
  }, []);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-monaco-host
      data-marker-count={markers.total}
      data-marker-errors={markers.errors}
      data-worker-error={workerError ? "true" : undefined}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-zinc-800 bg-zinc-900/70 px-2 text-[11px] text-zinc-400">
        <Braces size={14} className="shrink-0 text-emerald-300" />
        <span className="truncate">JSON 语言服务 · 本地 Worker</span>
        <span
          className={`ml-auto shrink-0 tabular-nums ${
            markers.errors > 0 ? "text-red-300" : markers.warnings > 0 ? "text-amber-300" : "text-zinc-500"
          }`}
          data-json-diagnostics
        >
          {markers.total === 0
            ? workerError
              ? "诊断不可用"
              : "无问题"
            : `${markers.total} 个问题`}
        </span>
        <button
          type="button"
          className="action min-h-6 shrink-0 px-2 text-xs"
          onClick={() => void formatDocument()}
          aria-label="格式化 JSON"
          title="格式化 JSON（Shift+Alt+F）"
        >
          格式化
        </button>
      </div>
      {workerError && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
        >
          <AlertTriangle size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">{workerError}</span>
          <button type="button" className="action min-h-7 shrink-0 px-2 text-xs" onClick={retryWorker}>
            <RotateCcw size={13} />
            重试
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="absolute inset-0" data-monaco-container />
        {!ready && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-zinc-500">
            正在初始化本地编辑器…
          </div>
        )}
      </div>
    </div>
  );
}
