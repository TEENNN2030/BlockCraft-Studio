/**
 * Loader for the code-split Monaco editor chunk.
 *
 * Chromium remembers a failed dynamic `import()` for the lifetime of the document, so a
 * retry on the same URL would keep rejecting even after the network recovers. The build
 * emits the editor chunk under a stable, unhashed file name (see vite.config.ts) so this
 * loader can verify the resource is reachable *before* calling `import()`; a failed
 * preflight never poisons the module map and "重试加载" can simply try again.
 */
import type { ComponentType } from "react";
import type { MonacoCodeEditorProps } from "../MonacoCodeEditor.js";

export interface MonacoModule {
  MonacoCodeEditor: ComponentType<MonacoCodeEditorProps>;
}

const MONACO_CHUNK_FILE = "monaco-editor.js";
const RESOURCE_ERROR = "本地代码编辑器资源加载失败";

let cachedModule: MonacoModule | null = null;

/** Production chunk sits next to the entry chunk; dev has no prebuilt chunk. */
function monacoChunkUrl(): string | null {
  if (import.meta.env.DEV) return null;
  const base = import.meta.url;
  return `${base.slice(0, base.lastIndexOf("/") + 1)}${MONACO_CHUNK_FILE}`;
}

/** Re-request the editor stylesheet if its first fetch failed together with the chunk. */
function refreshFailedStylesheet(): void {
  if (typeof document === "undefined") return;
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')) {
    if (!link.href.includes("/MonacoCodeEditor-") || !link.href.endsWith(".css")) continue;
    if (link.sheet !== null) continue;
    const fresh = link.cloneNode(false) as HTMLLinkElement;
    link.replaceWith(fresh);
  }
}

async function preflight(url: string): Promise<void> {
  try {
    // HEAD avoids downloading the chunk twice: the actual import() fetches the body.
    const response = await fetch(url, { method: "HEAD" });
    if (!response.ok) {
      throw new Error(`${RESOURCE_ERROR}（HTTP ${response.status}）。`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(RESOURCE_ERROR)) throw error;
    throw new Error("无法连接本地代码编辑器资源，请检查网络或服务后重试。");
  }
}

export async function loadMonacoEditorModule(attempt = 0): Promise<MonacoModule> {
  if (cachedModule) return cachedModule;
  const chunkUrl = monacoChunkUrl();
  if (chunkUrl) {
    await preflight(chunkUrl);
    refreshFailedStylesheet();
  }
  try {
    // Dev retries use a cache-busting query; the production chunk is always imported by
    // its canonical URL because sibling chunks statically import it by that URL.
    const loaded = (
      import.meta.env.DEV && attempt > 0
        ? await import(
            /* @vite-ignore */ `${new URL(["..", "MonacoCodeEditor.tsx"].join("/"), import.meta.url).href}?retry=${attempt}`
          )
        : await import("../MonacoCodeEditor.js")
    ) as MonacoModule;
    if (!loaded?.MonacoCodeEditor) throw new Error("模块未导出编辑器组件");
    cachedModule = loaded;
    return loaded;
  } catch (error) {
    const detail = error instanceof Error && error.message ? error.message : "未知错误";
    throw new Error(`代码编辑器模块解析失败：${detail}。请点击“刷新页面”重试。`);
  }
}
