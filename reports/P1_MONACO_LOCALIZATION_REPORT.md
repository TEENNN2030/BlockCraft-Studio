# 第四阶段：Monaco 本地化与离线可靠性改造报告

> 项目：BlockCraft-Studio（MC Addon Studio）  
> 范围：Monaco Editor 本地化、Worker 本地化、JSON 语言服务配置、模型生命周期与错误处理、加载性能与自动化验收  
> 验证环境：Chromium 1223（Playwright headless，1920×1080 / 390×844，zh-CN）；生产构建预览 `http://127.0.0.1:4173`（`vite preview`），开发环境 `vite dev`

## 0. 结论摘要

- Monaco 及所需 Worker **全部来自本地构建产物**（`/assets/*`），不再依赖 jsDelivr 或其他公共 CDN；全流程外部请求数为 **0**。
- **离线可用**：阻断全部非本地请求（含 jsDelivr / unpkg / cdnjs 等）后，打开 / 重开 / 刷新后重新打开代码编辑器均正常，JSON Worker 正常启动，非法 JSON 诊断与格式化均有效；离线测试 14/14 通过，外部请求尝试 0 次。
- JSON 语言服务（语法高亮、错误诊断、格式化）在本地 JSON Worker 中真实工作，已用「尾随逗号 / 不完整 JSON / 空文档 / 合法 JSON」逐项验证，而非仅验证编辑器能显示。
- 自动化验收（Playwright 真实浏览器）：**78/78 项断言通过**（A 基础 26、B 离线 14、C 回归 16、D 错误处理 16、M 移动端 6）。
- `pnpm typecheck`、`pnpm test`（57 项）、`pnpm build`、本阶段文件 `biome lint` 全部通过。
- 生产构建下首次打开 JSON 视图 **404–433 ms**（3 次冷 profile；A 测试中 411–961 ms 波动），主入口 JS 678.30 KB（改造前 689.53 KB，未增大）；Monaco 懒加载分包 4,124.19 KB（gzip 1,071.80 KB），仅在桌面端打开文本文件时请求。

---

## 1. 第一步：现状审计

### 1.1 改造前依赖链

```
FileContent.tsx
  └─ @monaco-editor/react@^4.7.0（仅此一处 import Editor, { OnMount }）
       └─ @monaco-editor/loader@1.7.0
            └─ 注入 <script src="https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1/min/vs/loader.js">
                 └─ AMD loader 从 jsDelivr 加载 editor.main.js / editor.api / jsonMode / lspLanguageFeatures / worker 模块
```

- `apps/web/package.json` 只声明了 `@monaco-editor/react`；`monaco-editor` 仅作为 peer 依赖被 lockfile 解析为 `0.58.0`，未直接声明，**实际运行时从 CDN 加载的是 0.55.1**（版本与本地包不一致）。
- 未调用 `loader.config({ paths: ... })`，因此使用 loader 默认 `paths.vs = https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1/min/vs`。
- 未设置 `MonacoEnvironment`，无本地 Worker。

### 1.2 逐项审计结论

| 审计项 | 改造前现状 |
| --- | --- |
| `@monaco-editor/react` 使用方式 | 仅 `apps/web/src/components/FileContent.tsx`：`<Editor path={selectedPath} language={inferLanguage(path)} value={entry.content} onChange={v => updateTextFile(path, v ?? "")} theme="vs-dark" options={{minimap:{enabled:false}, fontSize:14, tabSize:2, automaticLayout:true}} onMount=... />`；模型由库内部按 `path` 创建/复用，卸载时 dispose（`keepCurrentModel` 默认 false） |
| loader 配置与初始化位置 | 无任何 `loader.config` / `loader.init` 调用，初始化完全发生在 `@monaco-editor/react` 内部首次挂载时 |
| 是否存在 CDN 配置 | 是（隐式默认值）：jsDelivr `monaco-editor@0.55.1/min/vs` |
| Vite 构建配置 | 原 `vite.config.ts` 只有 `react()`、`tailwindcss()`、`server.port/fs.deny/proxy`；无 `optimizeDeps` / `build.rollupOptions` / worker 配置 |
| Worker 配置 | 无本地 Worker；`editor.worker`、`json.worker` 由 CDN 的 `workers-*.js` 模块 + blob 方式创建 |
| JSON 语言服务/诊断/格式化注册 | 由 CDN 的 `jsonMode-*.js`、`lspLanguageFeatures-*.js` 自动注册；默认诊断 `allowComments: true`；格式化通过 `editor.action.formatDocument` |
| 桌面端 Monaco / 移动端 textarea 切换 | `compact = window.matchMedia("(max-width: 767px)")`；`!compact` 用 `<Editor>`，`compact` 用 `<textarea aria-label={selectedPath}>` |
| 双向同步 | 单向 props 回路：`value={entry.content}`（store → 编辑器）+ `onChange → updateTextFile(path, val)`（编辑器 → store）；store `commit` 对同路径 650 ms 内合并历史，随后自动保存到 IndexedDB |
| 当前构建产物是否包含 Monaco | **否**。`dist/index.html` 只引用入口 `index-*.js`（689.53 KB，gzip 214.80 KB）与 `index-*.css`，Monaco 全部来自 CDN |

### 1.3 改造前来自 CDN 的资源（实测，`ux-review/p1-monaco/before-metrics.json`）

共 **13 个外部资源 + 2 个 CDN Worker**，外部资源传输合计 **872,726 字节**（dev 环境首次打开 JSON 视图实测 5,922 ms）：

| 类型 | 字节 | URL |
| --- | ---: | --- |
| script | 9,709 | `.../monaco-editor@0.55.1/min/vs/loader.js` |
| script | 16,169 | `.../min/vs/editor/editor.main.js` |
| script | 491 | `.../min/vs/nls.messages-loader.js` |
| script | 1,101 / 1,206 / 1,732 / 950 | `.../min/vs/monaco.contribution-*.js` ×4 |
| script | 3,722 | `.../min/vs/basic-languages/monaco.contribution.js` |
| script | 738,049 | `.../min/vs/editor.api-CalNCsUg.js` |
| script | 824 | `.../min/vs/workers-DcJshg-q.js` |
| link | 87,231 | `.../min/vs/editor/editor.main.css` |
| script | 4,324 | `.../min/vs/jsonMode-DULH5oaX.js` |
| script | 7,218 | `.../min/vs/lspLanguageFeatures-kM9O9rjY.js` |
| Worker | — | `assets/editor.worker-Be8ye1pW.js`、`assets/json.worker-DKiEKt88.js`（由 CDN 模块创建） |

### 1.4 需要单独处理的 Worker

- **Editor Worker**（`editor.worker.js`）：编辑器基础能力（文本同步、查找等）。
- **JSON Worker**（`json.worker.js`，Monaco 以 `label === "json"` 请求）：JSON 语法诊断与格式化。

### 1.5 推荐方案及原因

**移除 `@monaco-editor/react` 与 AMD loader，直接依赖本地 `monaco-editor@0.58.0` 的 ESM 子路径，按需导入并自行管理 Worker 与模型。**

1. 只导入 `editor/editor.api.js`（API）、`features/register.all.js`（编辑器核心功能：查找、折叠、括号匹配、格式化命令、右键菜单等）、JS/TS 语言定义（仅语法高亮分词）、`languages/features/json/register.js`（JSON 语言服务）——**不加载 HTML/CSS/TS 语言服务**等无关语言包。
2. 用 Vite 原生 `?worker` 导入 `editor.worker.js` 与 `json.worker.js`，在 `MonacoEnvironment.getWorker` 中按 `label` 返回本地 Worker，dev 与生产逻辑一致。
3. 不引入任何新框架或运行时依赖；Monaco 作为独立懒加载 chunk，仅在桌面端打开文本文件时下载，不阻塞工作台首屏。
4. 保持现有 `projectStore` / `updateTextFile` / 自动保存 / 文件管理不变，仅重写代码编辑器组件及其加载器。

> 按要求，审计完成后直接进入实施，未等待额外确认。

---

## 2. 改动清单

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `apps/web/package.json` | 移除 `@monaco-editor/react`；新增 `"monaco-editor": "0.58.0"`（精确版本） | 去掉 CDN loader 链路，改为本地 ESM 直接依赖 |
| `pnpm-lock.yaml` | 同步上述依赖变更 | 锁文件一致性 |
| `apps/web/vite.config.ts` | 新增 `optimizeDeps.exclude: ["monaco-editor"]`、`build.chunkSizeWarningLimit: 5000`、`build.rollupOptions.output.chunkFileNames`（仅 `MonacoCodeEditor` chunk 固定为 `assets/monaco-editor.js`，其余保持 hash） | 避免 dev 预构建触碰 Worker 入口；Monaco 有意作为大分包懒加载；固定文件名用于加载前预检（见 3.6） |
| `apps/web/src/vite-env.d.ts`（新） | `/// <reference types="vite/client" />` | 为 `?worker` 导入提供类型 |
| `apps/web/src/components/monaco/setup.ts`（新） | 本地 Monaco 装配：导入 editor.api、register.all、JS/TS 语言定义、JSON 语言服务、两个 `?worker`；设置 `MonacoEnvironment.getWorker`；监听 Worker `error` 并派发 `studio:monaco-worker-error`；`configureJsonLanguage()` 配置 JSON 诊断与模式；`resetJsonWorker()`；测试钩子 `window.__mcStudioMonaco` | Monaco 本地加载与 Worker/语言服务的唯一入口 |
| `apps/web/src/components/monaco/model.ts`（新） | `inferLanguage(path)`、`buildModelUri(projectId, path)` 纯函数 | 语言映射与按项目隔离的模型 URI，便于单测 |
| `apps/web/src/components/monaco/loader.ts`（新） | 分包加载器：生产环境先 HEAD 预检 `assets/monaco-editor.js` 再 `import()`；失败重试重新预检；失败样式表重建 link；模块级缓存；开发环境重试使用带 query 的模块 URL | 规避 Chromium 对失败动态导入的文档级缓存，使「重试加载」真正可恢复 |
| `apps/web/src/components/MonacoCodeEditor.tsx`（新） | 编辑器 React 绑定：每项目+路径唯一 URI 模型、创建/切换/卸载 dispose、视图状态记忆（≤40）、外部值同步（`executeEdits` + 抑制回写）、`focusRange` 定位、诊断计数（`onDidChangeMarkers`）、格式化按钮与 EOL 保持、Worker 错误提示条 + 重试、工具栏（本地 Worker 标识 / 诊断计数 / 格式化） | 替代 `@monaco-editor/react`，并补齐状态隔离与错误处理 |
| `apps/web/src/components/FileContent.tsx`（重写） | 移除 `@monaco-editor/react`；桌面端通过 `loadMonacoEditorModule` 动态加载 `MonacoCodeEditor`（20 s 超时、失败错误卡 +「重试加载」/「刷新页面」）；移动端继续使用 `textarea`；PNG 预览/不支持提示保持不变 | 懒加载与错误恢复；保持既有移动端降级与文件展示逻辑 |
| `apps/web/test/monacoModel.test.ts`（新） | `inferLanguage` / `buildModelUri` 单元测试（5 项） | 覆盖语言映射、URI 项目隔离与编码 |
| `ux-review/p1-monaco/` | 改造前后性能数据、E2E 结果、离线网络记录、截图 | 验收证据 |

**未改动**（`git show --stat` 可核对本阶段 commit 仅含上列文件）：P0 校验规则与校验面板、物品编辑器三栏布局与交互、贴图编辑器、配方编辑器、项目数据结构、整体 UI 框架、`projectStore` 文件编辑/自动保存/历史版本逻辑。

---

## 3. 技术方案

### 3.1 Monaco 如何本地加载

`setup.ts` 的导入图：

```ts
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/features/register.all.js";          // 编辑器核心功能（查找/折叠/括号匹配/格式化命令/右键菜单等）
import "monaco-editor/languages/definitions/javascript/register.js"; // 仅 JS 语法高亮分词
import "monaco-editor/languages/definitions/typescript/register.js"; // 仅 TS 语法高亮分词
import { jsonDefaults } from "monaco-editor/languages/features/json/register.js"; // JSON 语言服务
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";
```

- 无 AMD loader、无 `@monaco-editor/loader`、无任何外部 URL。
- 未导入 `monaco-editor` 根入口（会带入 70+ 语言定义与 HTML/CSS/TS 语言服务）；未导入 CSS/HTML 语言服务。
- 曾尝试进一步裁剪 `register.all.js` 为手工功能列表：会导致 `codicon.css` 无法被 Rollup 解析（0.58 的 exports 仅映射 `.js`），且缺失查找/折叠/格式化命令，同时 `jsonMode` 反而从 60 KB 增大到 1.29 MB，因此保留 `register.all.js` 并记录该结论。
- 版本固定 `0.58.0`，与 lockfile 中原 peer 解析版本一致。

### 3.2 Worker 如何本地加载

```ts
globalThis.MonacoEnvironment = {
  getWorker(_workerId, label) {
    if (label === "json") return trackWorker(new JsonWorker(), "json");
    return trackWorker(new EditorWorker(), "editor");
  },
};
```

- Vite `?worker` 在 dev 下从本地模块图加载，在生产构建下输出独立 Worker 文件：
  - `/assets/json.worker-D3GCTToh.js`（448.84 KB，gzip 后约 129.5 KB）
  - `/assets/editor.worker-BahPtb1w.js`（317.04 KB，gzip 后约 91.5 KB）
- `trackWorker` 监听 Worker `error` 事件 → `window.dispatchEvent(new CustomEvent("studio:monaco-worker-error", { detail }))`，由编辑器组件展示错误条。
- 全程无指向 CDN 的 Worker 地址。

### 3.3 JSON 语言服务如何初始化

- `configureJsonLanguage()` 在编辑器首次创建时执行一次：

```ts
jsonDefaults.setDiagnosticsOptions({
  validate: true, allowComments: false, comments: "error", trailingCommas: "error",
  schemas: [], enableSchemaRequest: false, schemaValidation: "warning", schemaRequest: "warning",
});
jsonDefaults.setModeConfiguration({
  documentFormattingEdits: true, documentRangeFormattingEdits: true, completionItems: true,
  hovers: true, documentSymbols: true, tokens: true, colors: true,
  foldingRanges: true, diagnostics: true, selectionRanges: true,
});
```

- 模型语言为 `json` 时，Monaco 自动激活 JSON 语言：懒加载 `jsonMode` chunk（60.52 KB）并创建本地 JSON Worker；诊断结果通过 `monaco.editor.onDidChangeMarkers` 汇总为工具栏计数（`[data-json-diagnostics]`、`data-marker-count`、`data-marker-errors`）。
- 格式化：工具栏按钮调用 `editor.getAction("editor.action.formatDocument").run()`；`Shift+Alt+F` 走 Monaco 内置快捷键。
- **EOL 处理**：Monaco 独立版 JSON 格式化固定输出 CRLF 编辑；`formatDocument` 在格式化后若模型原 EOL 为 LF，则用一次 `executeEdits` 将 CRLF 规范回 LF，避免格式化 LF 项目文件时全文件换行符变化；新建单行/空文件模型固定 LF（与项目文件约定一致）。

### 3.4 Vite 如何处理相关资源

- 动态 `import()` 自动拆分：`MonacoCodeEditor` 进入独立 chunk（JS 4,124.19 KB / gzip 1,071.80 KB；CSS 191.53 KB / gzip 28.44 KB，含 codicon 字体 154.52 KB）。
- `jsonMode`（60.52 KB / gzip 17.85 KB）为 Monaco 内部动态导入，仅当 JSON 模型激活时请求。
- Worker 由 `?worker` 单独输出，不进入主包。
- `optimizeDeps.exclude: ["monaco-editor"]` 防止 dev 预构建改写 Worker 入口。
- `build.rollupOptions.output.chunkFileNames`：`MonacoCodeEditor` chunk 输出为固定名 `assets/monaco-editor.js`（其余 chunk 保持 `[name]-[hash].js`）。

### 3.5 如何保证按需加载

- `FileContent` 仅在 `needsMonaco = 选中文本文件 && !compact` 时调用 `loadMonacoEditorModule`；移动端只渲染 `textarea`，**不会请求 Monaco chunk**（E2E 已断言）。
- 打开项目、切换工作台、查看图片等操作不触发 Monaco 下载；主入口 JS 678.30 KB（gzip 211.12 KB），与改造前 689.53 KB 持平略小。
- 首次打开 JSON 视图新增 7 个本地请求（含 1 个 HEAD 预检），见第 5 节。

### 3.6 加载器与「重试加载」为什么这样实现

- Chromium 会在文档生命周期内缓存**失败的动态 `import()`**：同一 URL 在网络恢复后再次 `import()` 仍直接 reject；即使加 query 重新加载主 chunk，`jsonMode` 等兄弟 chunk 会按原始 URL 反向 import 主 chunk，同样被缓存失败。
- 因此生产构建把编辑器 chunk 固定为 `assets/monaco-editor.js`，加载器在 `import()` 之前先 `fetch(url, { method: "HEAD" })` 预检：预检失败时**不会调用 `import()`**，模块缓存不被污染；点击「重试加载」只需重新预检并在成功后走正常的静态 `import()`。
- 失败样式表（`<link rel="stylesheet">` 且 `sheet === null`）在重试时克隆重建以触发重新请求。
- 开发环境无预构建 chunk，重试使用 `?retry=N` 的模块 URL。
- 加载成功后的模块在加载器内缓存，后续挂载不再重复请求。

### 3.7 模型与状态管理

- 模型 key：`${projectId}\n${path}`；URI：`inmemory://studio/<encodeURIComponent(projectId)>/<分段编码的 path>`，不同项目同名文件互不冲突。
- 首次创建：`getModel(uri)?.dispose()` → `createFileModel` → `editor.create`；切换文件：保存旧视图状态 → 创建新模型 → `setModel` → 恢复新视图状态 → dispose 旧模型；卸载：dispose 订阅、保存视图状态、dispose editor 与 model。
- 外部 store 变化（撤销/重做、可视化编辑器修改、恢复历史版本、AI 应用）→ `executeEdits` 全量替换并 `suppressRef` 抑制回写；用户编辑 → `onDidChangeModelContent` → `onChange` → `updateTextFile`（`value` 未变则早退，避免循环）。
- 未改动 `projectStore`、`FileContent` 之外的任何文件编辑/自动保存逻辑。

### 3.8 错误处理

| 场景 | 行为 |
| --- | --- |
| 模块加载失败 | 预检失败后约 40 ms 内显示错误卡「代码编辑器加载失败」+ 原因 +「重试加载」/「刷新页面」，不进入 Loading；不创建模型，文件内容不受影响 |
| 重试加载 | 重新预检 → 成功则 `import()` 并挂载；失败则再次显示错误卡 |
| JSON Worker 初始化失败 | Worker `error` 事件 → 提示条「JSON 语言服务 Worker 加载失败，语法诊断与格式化暂不可用。」+ 诊断计数显示「诊断不可用」+「重试」按钮 |
| Worker 重试 | `resetJsonWorker()`（触发 JSON WorkerManager 丢弃旧 client）+ 重建编辑器/模型（epoch）→ 新本地 Worker → 诊断与格式化恢复 |
| 空 JSON | 编辑器正常显示与编辑；Monaco JSON 语言服务对空文档不产生诊断（见已知问题 7）；输入 `{` 立即产生诊断 |
| 非法 JSON | markers + 红色波浪线 + 工具栏「N 个问题」 |
| 切换过程中卸载 | 快速切换可视化/JSON 3 次、列表切换文件：无未捕获错误，最终仅 1 个模型且 URI/内容正确 |
| 刷新页面 | 项目快照与选中文件自动保存于 IndexedDB；重新打开后内容保持 |

---

## 4. 测试结果

### 4.1 静态检查、单测与构建

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（`packages/bedrock`、`apps/api`、`apps/web`） |
| `pnpm test` | 通过：6 个测试文件、57 项测试（新增 `test/monacoModel.test.ts` 5 项） |
| `pnpm build` | 通过（bedrock tsc → web vite build → api tsc） |
| `pnpm exec biome lint`（本阶段 8 个文件） | 通过：0 error / 0 warning |

最终构建产物（`apps/web/dist`）：

| 文件 | 大小 | gzip | 加载时机 |
| --- | ---: | ---: | --- |
| `assets/index-BS4R7Waa.js` | 678.30 KB | 211.12 KB | 首屏 |
| `assets/index-MUUSt5rQ.css` | 61.39 KB | 11.10 KB | 首屏 |
| `assets/monaco-editor.js` | 4,124.19 KB | 1,071.80 KB | 桌面端首次打开文本文件 |
| `assets/MonacoCodeEditor-C2-Y6wBT.css` | 191.53 KB | 28.44 KB | 同上 |
| `assets/jsonMode-D4dxFyex.js` | 60.52 KB | 17.85 KB | JSON 模型激活时 |
| `assets/json.worker-D3GCTToh.js` | 448.84 KB | — | JSON 语言服务 Worker |
| `assets/editor.worker-BahPtb1w.js` | 317.04 KB | — | 编辑器基础 Worker |
| `assets/codicon-MIjLT6Vj.ttf` | 154.52 KB | — | 图标字体（编辑器内） |
| `assets/javascript-BsBKpr6X.js` / `typescript-CDnb92BO.js` | 0.83 / 4.93 KB | 0.46 / 1.96 KB | JS/TS 高亮分词 |

### 4.2 Playwright E2E（生产构建预览，真实浏览器）

脚本与原始结果位于 `ux-review/p1-monaco/e2e-results.json`（A/D/C/M）与 `offline-network.json`（B）。

| 分组 | 通过/总数 | 覆盖内容与关键实测 |
| --- | --- | --- |
| **A 基础功能** | 26/26 | 导入 `.mcaddon`；打开物品 JSON 后 Monaco 可见（首开 411–961 ms）；工具栏「JSON 语言服务 · 本地 Worker / 无问题」；语法高亮 token `mtk*`；仅 1 个模型且 URI 为 `inmemory://studio/<pid>/BP/items/alpha_blade.json`；初始内容与文件一致；合法 JSON 无诊断；**真实键盘输入**（选中 `64` 键入 `32`）→ 模型更新 → IndexedDB 自动保存 → 头部「已保存到本机」；非法 JSON（尾随逗号）→ 2 个问题、2 处 `.squiggly-error`、消息 `Trailing comma`；格式化 → 28 行缩进、与 `JSON.stringify(obj,null,2)` 完全一致、自动保存；切换 beta_blade（模型替换、旧模型释放）→ 切回 alpha 内容正确；新建项目后旧模型释放（models=0），新项目 `BP/manifest.json` 使用新 projectId 模型且无旧内容；切回原项目内容与 URI 正确；**刷新页面**后重新打开内容仍在；全流程外部请求 0、Monaco 资源与 2 个 Worker 均来自 `/assets/`、无页面错误 |
| **B 离线测试** | 14/14 | `context.route` 放行本地源、其余全部 abort 并记录：离线首开 478 ms；初始「无问题」；JSON Worker `/assets/json.worker-D3GCTToh.js`、Editor Worker `/assets/editor.worker-BahPtb1w.js` 均本地；非法 JSON 诊断（`Trailing comma`）与格式化有效；切到可视化再切回 JSON 正常；**离线刷新页面**后重新打开仍正常（825 ms）且诊断/格式化有效；页面资源全部本地；**外部请求尝试 0、CDN 尝试 0**；无页面错误 |
| **C 回归测试** | 16/16 | 文件树（10 个文件）打开 JSON → Monaco、打开 PNG → 图片预览且模型释放为 0、打开 `manifest.json` 正常；JSON 改为 16 → 可视化编辑器显示 16 → 改为 8 → JSON 模型同步为 8 并自动保存；顶部撤销 → 回到 16、重做 → 回到 8（Monaco 模型同步）；历史版本面板有记录并可对比；物品编辑器三栏（预览 + 组件面板 + 属性面板）显示已保存堆叠数 8；贴图编辑器正常打开（1 项 · 1 真实）；P0 校验面板「项目校验 · 行为包和资源包已通过校验」；导出 `.mcaddon` 解包含 `"minecraft:max_stack_size": 8` 与 `pixel_swap.png`；重新导入导出包内容一致；无页面错误、无外部请求 |
| **D 错误处理** | 16/16 | 拦截 `assets/monaco-editor.js` → 40 ms 内出现错误卡（「代码编辑器加载失败」「重试加载」「刷新页面」，Loading 已消失，models=0）→ 解除拦截点「重试加载」→ Monaco 恢复且非法 JSON 诊断生效；首次打开即拦截 `json.worker-*.js` → 提示条 +「诊断不可用」→ 解除后点「重试」→ 新本地 Worker 启动、诊断与格式化恢复；空 JSON 正常打开不崩溃、输入 `{` 诊断生效、恢复合法 JSON 诊断清除；可视化/JSON 快速切换 3 次与列表切换文件后 models=1、URI 正确、无页面错误；修改为堆叠数 20 后刷新页面 → 内容与干净模型恢复 |
| **M 移动端** | 6/6 | 390×844：物品 JSON 视图渲染 `textarea[aria-label="BP/items/alpha_blade.json"]`、无 Monaco；初始内容正确；编辑为堆叠数 12 → 自动保存；**未请求 Monaco chunk**；刷新后内容保持；无页面错误、无外部请求 |

合计：**78/78 通过**。

### 4.3 离线网络请求记录（`offline-network.json`）

- 阻断方式：`context.route('**/*')` —— 仅放行 `http://127.0.0.1:4173`、`data:`、`blob:`；其余一律 `abort` 并记录；另按 CDN 正则（jsDelivr / unpkg / cdnjs / esm.sh / skypack / jspm）单独统计。
- **外部请求尝试：0 个**；**CDN 尝试：0 个**。
- 本地请求集合（10 个）：
  `/`、`/assets/index-BS4R7Waa.js`、`/assets/index-MUUSt5rQ.css`、`/api/cloud/auth/me`（既有后端探测，未起后端时为 404/500 既有噪声）、`/assets/monaco-editor.js`（HEAD 预检 + GET）、`/assets/MonacoCodeEditor-C2-Y6wBT.css`、`/assets/jsonMode-D4dxFyex.js`、`/assets/json.worker-D3GCTToh.js`、`/assets/editor.worker-BahPtb1w.js`、`/assets/codicon-MIjLT6Vj.ttf`。
- Worker：`/assets/json.worker-D3GCTToh.js`、`/assets/editor.worker-BahPtb1w.js`。
- 对照改造前（`before-offline.json`）：阻断外部请求后 **9,045 ms 超时失败**，Monaco 不可见（`MONACO_TEXT_LEN 0`），控制台 `Monaco initialization: error` ×2，仅 `loader.js` 被 BLOCKED。

---

## 5. 性能数据

### 5.1 改造前后对比

| 指标 | 改造前 | 改造后 | 说明 |
| --- | --- | --- | --- |
| Monaco 首次打开耗时 | dev：5,922 ms（离线阻断后 9,045 ms 超时失败） | **生产构建：404–433 ms**（3 次冷 profile：404/417/433 ms；诊断就绪 406/418/436 ms）；A 测试 411–961 ms；dev：6,024 ms | 改造前耗时全部花在 CDN；改造后为本地资源。dev 需加载 164 个本地 ESM 源模块（Vite 未打包特性），故 dev 仍偏慢 |
| 是否依赖公共 CDN | **是**（jsDelivr，13 个资源 + 2 个 CDN Worker） | **否**（全流程外部请求 0；离线测试外部/CDN 尝试 0） | — |
| JSON Worker 来源 | 审计：CDN（`workers-DcJshg-q.js` 创建） | 本地 `/assets/json.worker-D3GCTToh.js`（448.84 KB） | 另有本地 `/assets/editor.worker-BahPtb1w.js`（317.04 KB） |
| Monaco JS 资源大小 | 入口 689.53 KB（gzip 214.80 KB）；Monaco 全部在 CDN（其中 `editor.api` 738,049 B 等） | 入口 678.30 KB（gzip 211.12 KB）+ 懒加载 `monaco-editor.js` 4,124.19 KB（gzip 1,071.80 KB）+ `jsonMode` 60.52 KB + CSS 191.53 KB + workers 765.88 KB + 字体 154.52 KB | 入口未增大；Monaco 仅在桌面打开文本文件时下载 |
| 离线加载 | 不可靠（失败） | **正常**（B 组 14/14） | 含离线刷新后重开 |

> 环境说明：改造前数据在 dev（5173）测得（当时 Monaco 完全来自 CDN，生产构建同样走 CDN）；改造后同时给出生产预览（4173）与 dev 数据，表中已标注环境，非同环境严格 A/B。

### 5.2 首次打开 JSON 视图的请求数量与体积（生产构建，冷 profile）

- 打开前请求：4 个（`/`、`index-*.js`、`index-*.css`、`/api/cloud/auth/me`）。
- 打开 JSON 视图新增：**7 个本地请求** —— `monaco-editor.js`（HEAD 预检，无 body）、`monaco-editor.js`（GET，gzip 1,071,797 B）、`MonacoCodeEditor-*.css`（28,439 B）、`jsonMode-*.js`（17,849 B）、`json.worker-*.js`（129,513 B）、`editor.worker-*.js`（91,492 B）、`codicon-*.ttf`（154,520 B）。
- 整个首次打开会话共 11 个请求，外部 0 个。
- 改造前：打开 JSON 视图新增 13 个 jsDelivr 资源请求（872,726 B）+ 2 个 CDN Worker。

### 5.3 改造后其他实测

- 离线首开 478 ms；离线刷新后重开 825 ms（B 组）。
- 移动端（390×844）打开 JSON 视图：Monaco chunk 请求数 0。

---

## 6. 截图（`ux-review/p1-monaco/`）

| 文件 | 内容 |
| --- | --- |
| `json-editor-1920.png` | 正常 JSON 编辑界面：语法高亮、工具栏「JSON 语言服务 · 本地 Worker / 无问题 / 格式化」 |
| `invalid-json-1920.png` | 非法 JSON 错误提示：红色波浪线、工具栏「2 个问题」、底部校验「1 个错误」 |
| `formatted-json-1920.png` | 格式化效果（紧凑 JSON → 28 行缩进，无诊断） |
| `offline-monaco-1920.png` | 离线（阻断全部非本地请求）状态下 Monaco 正常运行并完成格式化 |
| `mobile-textarea-390.png` | 移动端 390px textarea 降级界面（内容已编辑并保存） |
| `error-load-failed.png` | Monaco 模块加载失败错误卡（重试加载 / 刷新页面） |
| `error-worker-failed.png` | JSON Worker 失败提示条与「诊断不可用」 |
| `history-panel-1920.png` | 历史版本面板（回归验证） |
| `before-monaco-1920.png` / `before-offline-1920.png` | 改造前对照（CDN 加载 / 离线超时失败） |

---

## 7. 已知问题与未覆盖项（如实列出）

1. **生产 chunk 固定文件名**：`assets/monaco-editor.js` 不带 hash（用于加载前预检）。部署时应对 `index.html` 使用 no-cache，并对该文件采用协商缓存/短缓存，避免发版后旧 chunk 与新入口错配。
2. **预检成功但 import 中途失败**：若 HEAD 预检通过后、模块 GET 过程中网络中断，Chromium 仍会缓存该 URL 的失败；此时「重试加载」会继续失败，需要点击「刷新页面」（错误卡文案已明确提示）。
3. **Worker 运行期异常无心跳检测**：Worker 失败提示依赖 `error` 事件（脚本加载失败等）；Worker 启动成功后若在执行中途异常退出，当前没有额外探测机制。未观察到该场景。
4. **仅验证 Chromium**（Playwright chromium-1223 headless）。未测试 Firefox / Safari / 真实移动设备；未测试 Tauri / Electron 等桌面壳（项目当前为纯 Web）。
5. **dev 首次打开仍较慢**：约 6 s、164 个本地 ESM 源模块请求（Vite dev 未打包特性），未做额外优化；生产构建约 0.4 s。
6. **移动端 textarea 无语言能力**：无语法高亮、诊断与格式化（沿用既有降级设计，按要求保留）。
7. **空 JSON 文档无诊断**：Monaco JSON 语言服务把空/纯空白文档视为无错误（返回空 markers），未人为伪造诊断；P0 项目校验面板仍会提示问题。空文件可正常打开、编辑，输入不完整 JSON 后诊断立即生效。
8. **`window.__mcStudioMonaco`**：作为自动化测试的诊断钩子暴露在全局（仅在 Monaco 模块加载后存在，无敏感数据）。
9. **回归为冒烟级**：历史版本仅验证列表/对比可用，未逐个执行恢复；贴图编辑器仅验证打开；配方编辑器未纳入本阶段 E2E；AI 助手、登录/云端等未覆盖。物品编辑器/贴图编辑器/校验器等本阶段未改代码。
10. **改造前后性能非严格同环境 A/B**：改造前数据在 dev 测得（当时 Monaco 全部来自 CDN），改造后同时给出 prod 与 dev 数据并标注。
11. **`pnpm lint` 全仓**：因历史文件 CRLF/规则问题仍失败（非本阶段引入）；本阶段仅对本阶段 8 个文件执行 `biome lint` 并通过。

---

## 8. Git 提交

本阶段在全部测试完成后以独立 commit 提交，仅包含本阶段文件（不混入 P0 / 物品编辑器 / 贴图编辑器等前序阶段的未提交改动，它们仍保留在工作区）：

- `apps/web/package.json`、`pnpm-lock.yaml`
- `apps/web/vite.config.ts`
- `apps/web/src/vite-env.d.ts`
- `apps/web/src/components/FileContent.tsx`
- `apps/web/src/components/MonacoCodeEditor.tsx`
- `apps/web/src/components/monaco/{loader,model,setup}.ts`
- `apps/web/test/monacoModel.test.ts`
- `P1_MONACO_LOCALIZATION_REPORT.md`
- `ux-review/p1-monaco/*`（验收证据）

提交信息：`feat(web): bundle Monaco locally with offline-capable JSON language service`
