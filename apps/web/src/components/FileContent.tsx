import Editor, { type OnMount } from "@monaco-editor/react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { useTheme } from "../theme.js";

const compactScreen = window.matchMedia("(max-width: 767px)");
function subscribeScreen(listener: () => void) {
  compactScreen.addEventListener("change", listener);
  return () => compactScreen.removeEventListener("change", listener);
}

export function FileContent() {
  const { snapshot, selectedPath, updateTextFile, focusRange } = useProjectStore();
  const theme = useTheme();
  const compact = useSyncExternalStore(subscribeScreen, () => compactScreen.matches);
  const entry = selectedPath ? snapshot.files[selectedPath] : undefined;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<Parameters<OnMount>[0] | null>(null);
  function reveal() {
    const range = useProjectStore.getState().focusRange;
    if (!range) return;
    const input = textarea.current;
    const code = editor.current;
    const model = code?.getModel();
    if (input) {
      input.focus();
      input.setSelectionRange(range.start, range.end);
      const line = input.value.slice(0, range.start).split("\n").length - 1;
      input.scrollTop =
        line * Number.parseFloat(getComputedStyle(input).lineHeight) - input.clientHeight / 2;
    } else if (code && model) {
      const start = model.getPositionAt(range.start);
      const end = model.getPositionAt(range.end);
      code.setSelection({
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column,
      });
      code.revealLineInCenter(start.lineNumber);
      code.focus();
    } else return;
    useProjectStore.setState({ focusRange: undefined });
  }
  useEffect(() => {
    if (focusRange) reveal();
  }, [focusRange]);
  if (selectedPath && entry?.kind === "text") {
    if (compact)
      return (
        <textarea
          ref={textarea}
          aria-label={selectedPath}
          className="block h-full w-full resize-none bg-zinc-950 p-4 font-mono leading-relaxed text-zinc-200"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={entry.content}
          onChange={(e) => updateTextFile(selectedPath, e.target.value)}
        />
      );
    return (
      <Editor
        onMount={(instance) => {
          editor.current = instance;
          instance.onDidDispose(() => {
            editor.current = null;
          });
          reveal();
        }}
        theme={theme === "light" ? "light" : "vs-dark"}
        path={selectedPath}
        language={inferLanguage(selectedPath)}
        value={entry.content}
        onChange={(val) => updateTextFile(selectedPath, val ?? "")}
        options={{ minimap: { enabled: false }, fontSize: 14, tabSize: 2, automaticLayout: true }}
      />
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-zinc-400">
      {entry?.kind === "binary" && selectedPath && /\.png$/i.test(selectedPath) ? (
        <img
          src={"data:image/png;base64," + entry.base64}
          alt={selectedPath}
          className="size-40 border border-ink/8 bg-zinc-900 object-contain [image-rendering:pixelated]"
        />
      ) : selectedPath ? (
        "暂不支持预览此文件"
      ) : (
        "选择文件以查看或编辑"
      )}
    </div>
  );
}

function inferLanguage(path: string): string {
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".ts")) return "typescript";
  if (path.endsWith(".js")) return "javascript";
  return "plaintext";
}
