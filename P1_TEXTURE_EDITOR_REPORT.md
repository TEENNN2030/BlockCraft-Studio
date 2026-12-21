# 第三阶段：贴图编辑器改造报告

> 项目：BlockCraft-Studio（MC Addon Studio） · 范围：贴图编辑器、贴图库、贴图引用关系（PNG → `item_texture.json` → 物品 `minecraft:icon`）
> 验证方式：单元测试 + 真实浏览器 Playwright 全流程操作（37 步）+ 导出包解压校验

---

## 1. 改造前问题

### 1.1 审计结论（改造前代码）

| 维度 | 改造前实现 | 问题 |
| --- | --- | --- |
| 画布 | 单块 `<canvas>`，仅用 CSS 缩放，固定 1:1 像素映射 | 无缩放、无平移、无适应画布、无坐标显示；小尺寸贴图（16×16）在桌面几乎无法精确落点 |
| 工具 | 画笔 / 橡皮 / 填充 / 取色，工具栏按钮只写短标签 | 取色后不自动切回画笔；撤销/重做按钮无键盘快捷键；清空画布入口不明确 |
| 填充 | `Uint32Array` 对比 + 数组栈，基于 canvas `ImageData` | 工作在预乘 alpha 的 `ImageData` 上；重复入栈无去重，大区域填充在极端情况下可能溢出 |
| 读取/保存 | `new Image()` + `drawImage` 载入，`canvas.toDataURL("image/png")` 保存 | 全程经过 canvas 预乘 alpha 往返，半透明像素颜色值可能漂移（如 B=170 读回 169）；每次保存重编码整张 PNG |
| 撤销/重做 | 组件 state 保存 `ImageData` 快照，键盘事件绑在容器 `div` 上 | 必须焦点在容器内才生效；全局 Ctrl+Z 与页面级撤销存在冲突风险 |
| 尺寸 | 仅新建时可选择正方形尺寸；已有 PNG 不能改尺寸 | 改尺寸会静默丢弃/拉伸原图像素，无任何提示 |
| 触屏 | 仅单指 pointer 绘制 | 无双指缩放/平移；无 `touch-action` 保护 |
| 右侧面板 | 颜色 HEX/取色器/透明度/调色板/保存 | 缺少保存状态、当前尺寸、明确的影响范围提示；保存/另存为切换不直观 |
| 缩略预览 | 一个 `<canvas>` 直接 `drawImage` 主画布 | 无实际尺寸 1:1 预览，透明区域在深色背景上不易辨认 |
| 贴图库 | 列出 `RP/textures/` 下全部 PNG，`paths.length` 计数，只能按文件名搜索 | 不区分真实贴图 / 默认占位图 / 缺失贴图；看不到尺寸、路径、引用数、atlas 键；未注册图标键的「缺失贴图」完全不显示 |
| 引用关系 | `bindItemTexture` 只写新 atlas 条目并更新物品 icon key | **更换贴图后旧 atlas 条目永不清理**；旧 PNG 成为孤儿但无入口查看/清理；删除贴图无引用检查；物品面板仅用 `shared` 数字提示共享，不列出具体物品 |
| 数据安全 | 无删除贴图、无清理零引用、无修复缺失贴图 | 残留 atlas 条目与孤儿 PNG 长期累积；误删仍被引用的 PNG 无保护 |

### 1.2 贴图 / atlas / 物品引用关系（现状）

```
BP/items/<id>.json  minecraft:icon = "key" | { textures: { default: "key" } }
        │  (图标键 key)
        ▼
RP/textures/item_texture.json  texture_data[key] = { textures: "textures/items/xxx" }  (可为字符串或数组)
        │  (相对 RP 的路径，无 .png 后缀)
        ▼
RP/textures/items/xxx.png  (VFS 二进制，base64)
```

- 多个物品可共用同一个 icon key，从而共享同一张 PNG；
- 同一 PNG 也可被多个 key 指向，或同时被 `terrain_texture.json` 等其他 atlas 引用；
- 新物品创建时写入 1×1 紫色占位 PNG（`PLACEHOLDER_PNG_BASE64`）与 `${namespace}_${id}` 图标键。

### 1.3 可复用部分

- `VirtualFileSystem`（`readJson/writeJson/writeBase64/readBytes/delete`）、`useProjectStore.commit`（650ms 合并、50 步撤销栈、IndexedDB 自动保存）、`Panel` 弹层、`PngInput`、`listRegisteredItems`、P0 校验器与导出管线。

### 1.4 残留 atlas / 孤儿 PNG 的安全处理方案

- **atlas 条目**：绑定/更换贴图时，只在新贴图没有可复用 key 时新建唯一条目；旧 key 仅当**没有任何其他物品**引用它时才移除；若仍有物品使用则保留（并提示）。
- **PNG 文件**：更换贴图时**从不自动删除**旧 PNG，只记录为「零引用」；由用户通过贴图详情或「清理零引用」显式删除。
- **删除贴图**：被引用（`itemCount > 0`）、被其他 atlas 引用（`otherAtlas`）或没有 PNG 文件的条目禁止删除并给出原因；允许删除时同时移除指向它的 atlas 条目，保证不产生悬空引用。
- **清理零引用**：先计算影响清单（零引用 PNG + 无任何物品引用且无其他 atlas 引用的失效 atlas 条目），展示清单与数量，确认后才写入 VFS，且整次清理是单次 `commit`，可用顶部「撤销」完整恢复。
- **缺失贴图修复**：`unregistered:<iconKey>` 条目上传 PNG 后写入建议路径并注册对应 atlas key，物品 `minecraft:icon` 保持不变。

---

## 2. 改造后的布局和交互

### 2.1 贴图编辑器（以画布为核心的三栏工作区）

**桌面（≥768px）**：左侧竖向工具栏（`w-16`）· 中央画布（自适应剩余宽度）· 右侧属性与颜色面板（`w-[19rem]`）。

- **左侧工具栏**：画笔、橡皮擦、填充、取色器（全称标签 + `aria-pressed` 选中态）；分隔线；像素网格开关（`zoom ≥ 4` 时绘制 1px 网格）；撤销笔画 / 重做笔画（50 步，禁用态）；清空画布（空画布禁用）。
  - 画笔/橡皮支持按住拖动（Bresenham 连线，无断点）；右键临时擦除；取色器取样后自动切回画笔并把不透明度设为取样像素的 alpha；橡皮擦写入 `(0,0,0,0)` 真正透明；填充为 4 连通精确 RGBA 匹配，正确区分透明区域与颜色边界。
- **中央画布**（`canvas[aria-label="像素画布"]`）：
  - 棋盘格透明背景（裁剪到图像矩形）、最近邻缩放、外框描边、悬停像素指示框（橡皮时为红色描边）；
  - 视图状态 `{ zoom, panX, panY }`（CSS 像素 / 图像像素），backing store = CSS 尺寸 × DPR（≤3），`setTransform(dpr,…)`，`imageSmoothingEnabled=false`；
  - 缩放：滚轮（以光标为锚点，`Math.exp(-delta*0.0015)`，范围 0.1×–64×）、底栏「缩小 / 百分比 / 放大」；底栏「适应画布」（整数倍率向下取整，最高 32×）、「重置视图」（100% 居中）；
  - 平移：空格 + 左键拖动、鼠标中键拖动、双指同向拖动；平移始终 clamp，保证至少 24px 图像可见；
  - 移动端：单指绘制，双指 pinch 以两指中点为锚点缩放并同步平移；`touch-action: none`；
  - 底栏显示：当前工具 + 颜色块、像素坐标 `X — · Y —`（移出图像显示 `—`）、缩放百分比、`W × H px` 实际像素尺寸；
  - 窗口尺寸变化只触发重新 fit / clamp 平移，**不改变像素缓冲区真实尺寸**（`ResizeObserver` 在用户手动缩放/平移前自动 fit）。
- **右侧属性与颜色面板**：
  - 贴图信息：保存状态（`保存中… / 有未保存的更改 / 已保存 / 默认占位图 / 新贴图 · 未保存`）、文件名、路径或目标路径、尺寸、占位图说明、共享引用物品列表（含显示名与 identifier）；
  - 实时预览：缩略图（96px 框内按比例、`image-rendering: pixelated`）+ 1:1 实际大小画布（≤128px 时），直接从工作缓冲区 `putImageData` 绘制，**不使用任何模板占位图**；
  - 颜色：当前颜色预览块、`<input type="color">` 颜色选择器、HEX 输入（实时解析 `#RGB/#RRGGBB`，失焦无效回退并提示「请输入 #RGB 或 #RRGGBB 格式的颜色。」）、不透明度滑杆（0–255，显示 `XX% · A n`）、24 色常用调色板（选中态）；
  - 画布尺寸：宽/高数字输入（1–512 整数）+ 预设 `16/32/64/128/256/512`（保留现有尺寸并沿用 512 上限）+「应用尺寸」；越界提示「宽高需为 1–512 之间的整数。」；
  - 保存：`更新原图 / 另存为新图` 切换；更新原图时明确显示将覆盖的路径，共享物品 > 1 时琥珀色警告列出具体物品；另存为新图需填写名称（`^[a-z0-9_-]+$`，重名报错「已有同名贴图…」），并说明不改动原图；
  - 底栏：`取消` + 主按钮（`保存新图 / 保存并使用 / 保存（更新原图） / 保存（绑定到物品） / 保存（另存为新图）`）。
- **确认层**：
  - 改尺寸确认 `<dialog aria-label="更改画布尺寸">`：展示 `16 × 16 px → 8 × 8 px`；缩小时提示「超出新边界的像素会被裁剪并丢失原始像素数据（可通过撤销恢复本次操作）」；放大时提示「原有像素保留在左上角，新增区域填充为透明」；并说明「画布会立即按新尺寸重绘，不会静默覆盖原贴图文件；只有保存时才会写入项目」；
  - 放弃未保存更改确认 `<dialog aria-label="放弃未保存的更改">`：`继续编辑 / 放弃更改`。
- **键盘**：编辑器内 `Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z` 由编辑器捕获并 `stopPropagation`（输入框内与确认层/保存中不拦截）；空格仅在非输入目标时进入临时平移模式。
- **PNG 编解码**：`pngCodec.ts` 以 `CompressionStream('deflate')` / `DecompressionStream('deflate')` 实现 RGBA8 无损编解码（filter None 编码；解码支持 0–4 号 filter 含 Paeth），半透明像素字节精确写入 VFS，不经 canvas 预乘往返；非 RGBA8 或隔行 PNG 回退浏览器解码。超过 512×512 的 PNG 拒绝加载并保留原图。

### 2.2 贴图库（`TexturesWorkspace`）

- 头部：标题 + 统计「N 项 · R 真实 / P 占位 / M 缺失」；按钮「上传 PNG」「清理零引用 (N)」（N=0 时禁用）「新建贴图」；操作结果 `<output>` 提示条。
- 搜索 `input[aria-label="搜索贴图"]`：匹配文件名、路径、id、atlas 键、未注册图标键、引用物品 identifier/path/iconKey。
- 状态筛选：`全部 / 真实贴图 / 默认占位图 / 缺失贴图 (count)`，`aria-pressed` 选中态。
- 卡片字段：缩略图（真实=PNG、占位=琥珀图标+「默认占位图」、缺失=红色警告+「缺失贴图」）、状态徽标、`其他 atlas 引用` 徽标、文件名、尺寸（或「尺寸未知」）、路径（或「未生成 PNG 文件（图标键未注册）」）、引用数（或「0 件物品引用（零引用）」）、atlas 键；底部「详情[ · N 引用]」与「另存」。
- 点击缩略图：真实/占位 → 进入编辑器；缺失 → 打开详情（修复入口）。「另存」直接以 `saveAs` 模式打开编辑器。
- 清理弹窗 `<dialog aria-label="清理零引用贴图">`：列出零引用 PNG（含状态、尺寸、引用数）与失效 atlas 条目；说明不影响被引用贴图、其他 atlas 引用、可撤销；按钮「确认清理（删除 X 个文件、Y 个条目）」。
- 详情面板 `<dialog aria-label="贴图详情">`：状态/路径/尺寸/引用数/atlas 键/说明（占位、缺失、其他 atlas）；`编辑贴图 / 另存为新贴图`；缺失时「修复缺失贴图」+ `PngInput`；「引用物品」列表（identifier、路径、图标键、打开物品）；「绑定到物品」（选择物品 → 预展示影响范围：仅改此物品、原贴图 atlas 条目保留或移除、PNG 保留 → 绑定结果 `<output>`）；「删除贴图」（有引用/其他 atlas/无 PNG 时禁用并给出原因；否则二次确认，说明移除的 atlas 条目与「不会产生悬空引用…可通过撤销恢复」）。

### 2.3 物品编辑器内的贴图面板（`TexturePanel`）

- 保持 `TextureButton` 接口不变；按钮按状态区分：真实贴图显示缩略图；占位图琥珀色「默认占位图」；缺失红色「修复或更换贴图」并说明原因。
- 面板支持：`已有贴图 / 上传新图 / 替换原图` 三种模式 +「绘制新图 / 编辑贴图」内嵌像素编辑器；贴图网格显示缩略图、文件名、状态徽标、尺寸、引用数；搜索匹配文件名/路径/atlas 键/引用物品（含显示名）。
- 选择模式底部显示目标路径、尺寸、引用数及影响说明（仅此物品；原贴图 atlas 条目保留/移除；PNG 保留），已绑定则禁用主按钮。
- 替换模式琥珀色警告：「将覆盖 `<path>`。已识别 N 件物品使用此图，所有引用都会同步变化（显示名（identifier）、…）」并提示只想改当前物品时改用「上传新图/绘制新图」。

---

## 3. 修改和新增文件清单

### 引擎层 `packages/bedrock`

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `src/components/textureAtlas.ts` | 新增（123 行） | `ITEM_TEXTURE_ATLAS_PATH`、`MAX_TEXTURE_DIMENSION=512`、`extractIconKey`、`readItemTextureAtlas/writeItemTextureAtlas`、`atlasEntryTexturePaths`、`textureVfsPath/textureRelativePath`、`isPngBase64`、`parsePngDimensions`、`isPlaceholderPng` |
| `src/components/textureLibrary.ts` | 新增（516 行） | `listTextureAssets/getTextureAsset/listItemsUsingTexture/suggestMissingTexturePath/writeTextureFile/registerAtlasEntryForKey/assignTextureToItem/deleteTextureAsset/planTextureCleanup/cleanupUnusedTextures/fixMissingTexture/pruneItemAtlasForPath`；类型 `TextureAsset`（`status: real/placeholder/missing`、`atlasKeys`、`unregisteredIconKeys`、`items`、`itemCount`、`otherAtlas`） |
| `src/components/itemTextures.ts` | 修改 | `writeTexture` 增加 PNG 校验与 512 尺寸限制、模板字符串；`bindItemTexture` 委托 `assignTextureToItem`（不再残留旧 atlas key） |
| `src/components/itemEditor.ts` | 修改 | `deleteItemFile` 清理无引用 atlas key；`listRegisteredItems` 返回 `iconKey/texturePath/iconBase64/displayNameZh/displayNameEn` 等 |
| `src/index.ts` | 修改 | 导出上述模块 |
| `test/textureLibrary.test.ts` | 新增（459 行，13 测试） | 三状态识别、占位图判定、缺失路径修复、atlas 注册、共享绑定与旧 key 清理、零引用清理计划/执行/保护 otherAtlas、删除引用检查等 |

### 前端 `apps/web`

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `src/store/projectStore.ts` | 修改 | 新增 `assignTextureToItem`、`updateTexture`、`saveTextureAs`、`deleteTexture`、`cleanupTextures`、`fixMissingTexture`；`changeTexture` 改为基于引擎层安全写入/绑定（`writeTextureFile` / `writeTexture` / `assignTextureToItem`） |
| `src/components/texture-editor/pixelBuffer.ts` | 新增（209 行） | `PixelBuffer`、RGBA 像素操作、`paintLine`（Bresenham）、`floodFill`（visited 去重，修复大区域栈溢出）、`resizePixelBuffer`（左上锚定）、HEX 解析 |
| `src/components/texture-editor/viewTransform.ts` | 新增（135 行） | `computeFitView`、`zoomViewAt`、`screenToPixel`、`zoomStepView`、`resetView`、`clampZoom/clampPan` |
| `src/components/texture-editor/pngCodec.ts` | 新增（264 行） | RGBA8 PNG 无损编码/解码（CompressionStream/DecompressionStream，含全部 5 种 filter），canvas 回退 |
| `src/components/texture-editor/tools.ts` | 新增（8 行） | 工具 id 与中文标签 |
| `src/components/texture-editor/PixelCanvas.tsx` | 新增（705 行） | 画布渲染、DPR、棋盘格、网格、悬停指示、滚轮锚点缩放、空格/中键平移、双指 pinch、坐标转换、底栏控件 |
| `src/components/texture-editor/PixelPreview.tsx` | 新增（85 行） | 实时缩略预览 + 1:1 实际尺寸预览 |
| `src/components/texture-editor/TextureStatusBadge.tsx` | 新增（71 行） | 三状态徽标与缩略图组件 |
| `src/components/texture-editor/TextureDetailPanel.tsx` | 新增（423 行） | 贴图详情：引用物品、绑定、删除、修复缺失 |
| `src/components/PixelEditor.tsx` | 重写（529 → 935 行） | 三栏工作区、撤销重做、尺寸确认、保存/另存为、确认层 |
| `src/components/TexturesWorkspace.tsx` | 重写（136 → 485 行） | 贴图库：三状态、搜索/筛选、卡片、清理、详情、编辑器挂载 |
| `src/components/TexturePanel.tsx` | 重写（318 → 485 行） | 物品贴图面板：选择/上传/替换/绘制/编辑，影响范围与共享警告 |
| `src/components/Panel.tsx` | 修改（52 行） | 新增 `dataPixelEditor` 属性，供全局快捷键区分编辑器 |
| `src/index.css` | 修改 | `.studio-panel.editor` 改为全屏移动端 + 桌面 `h-[min(94dvh,56rem)] w-[96%]` |

### 测试与产物

| 文件 | 说明 |
| --- | --- |
| `apps/web/test/pixelBuffer.test.ts` | 13 测试：创建/克隆/比较、set/get 无混合与越界、HEX、`paintLine`、`floodFill`（透明/颜色/alpha/越界/512×512）、`resizePixelBuffer` |
| `apps/web/test/viewTransform.test.ts` | 8 测试：clampZoom、fit、分数缩放、锚点缩放、坐标映射、缩放平移后映射、pan clamp、zoomStep/reset |
| `apps/web/test/pngCodec.test.ts` | 3 测试：RGBA（含半透明 alpha=128）往返字节精确、PNG 签名/IHDR、篡改 IDAT 拒绝 |
| `ux-review/p1t-replace.png` | 测试用替换 PNG（16×16，含半透明像素 (249,115,22,200)） |
| `ux-review/p1-texture-editor/*.png` | 改造前/后截图与响应式截图（见第 9 节） |
| `ux-review/p1-texture-editor/e2e-results.json` | Playwright 37 步结果（全部通过，页面错误 0） |
| `ux-review/p1-texture-editor/verify-p1t.mcaddon` | C1 实际导出的 `.mcaddon`（解压验证用） |

---

## 4. 贴图资源与引用关系的实现方式

### 4.1 三状态判定（`listTextureAssets`）

1. 遍历 `item_texture.json` 的 `texture_data`（`textures` 可为字符串或数组）→ 得到 atlas key → PNG 路径集合；
2. 对每个路径：文件存在且等于 `PLACEHOLDER_PNG_BASE64` → `placeholder`；存在且为其他 PNG → `real`；不存在 → `missing`（`path` 保留）；
3. 遍历物品 `minecraft:icon` 的图标键：在 atlas 中已注册的，把物品引用挂到对应 PNG 资产；未注册的，创建 `id = unregistered:<iconKey>`、`status = "missing"`、`unregisteredIconKeys = [iconKey]` 的资产；
4. 同时扫描 `terrain_texture.json` 等其他 atlas 的引用，标记 `otherAtlas`（清理与删除时受保护）；
5. 排序：缺失 → 占位 → 真实，同状态按文件名。

### 4.2 绑定 / 更换（`assignTextureToItem`）

- 校验目标 PNG 存在、物品 JSON 可解析；
- 在 `texture_data` 中查找**已指向该 PNG** 的 key（字符串或数组元素），复用第一个；否则以 `namespace_<文件名>` 为基生成唯一 key 并写入；
- 更新物品 `minecraft:icon`（字符串或 `{ textures: { default } }` 两种形态均保持原结构）；
- 旧 key 仅当不再被**任何物品**的 icon 引用（且未在 `otherAtlas` 中）时从 atlas 移除；旧 PNG 文件不删除，只作为零引用资产存在；
- 返回 `TextureBindingResult`：`changed / iconKey / texturePath / previousIconKey / removedAtlasKeys / orphanedPaths`，用于界面提示。

### 4.3 删除（`deleteTextureAsset`）

- `itemCount > 0` → 拒绝（「仍有 N 件物品引用此贴图」）；
- `otherAtlas` → 拒绝；
- 无 PNG 路径 → 拒绝；
- 否则删除 PNG 文件并移除指向该路径的 atlas 条目（含数组内引用），返回被移除的 key 列表；整个过程是单次 store `commit`，可撤销。

### 4.4 清理零引用（`planTextureCleanup` / `cleanupUnusedTextures`）

- 计划 = 零引用且非 `otherAtlas` 的 PNG 资产 + 没有任何物品引用且不被其他 atlas 引用的 atlas 条目；
- 界面先展示完整清单，用户确认后一次 `commit` 执行，提示「已清理 X 个零引用贴图、Y 个失效 atlas 条目」；
- 被引用贴图、被其他 atlas 引用贴图永不在计划内。

### 4.5 缺失修复（`fixMissingTexture`）

- `unregistered:<iconKey>`：写入 `RP/textures/items/<iconKey>.png`（避开重名），并在 atlas 中注册同名 key（冲突时加后缀），物品 icon key 不变；
- 文件缺失的 atlas 条目：写回原路径；
- 修复后资产 id 由 `unregistered:…` 变为 PNG 路径，详情面板通过 `onRepaired(newAssetId)` 平滑切换到修复后的真实贴图条目（E2E 中发现并修复了「修复后详情面板消失」问题）。

### 4.6 界面层的确认与影响范围

- 物品面板「替换原图」：列出所有受影响物品的显示名 + identifier；
- 编辑器「更新原图」：显示覆盖路径，共享 > 1 时琥珀色警告并列出物品；
- 编辑器「另存为新图」：不修改原图与原绑定；从物品入口进入时会改为绑定到该物品；
- 详情「绑定到所选物品」：选择物品后即预展示影响范围（仅此物品；原贴图条目保留或移除；PNG 保留）；
- 清理零引用与删除贴图均有清单/确认步骤。

---

## 5. 测试项目及结果

### 5.1 自动化质量检查

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck` | 通过（bedrock / api / web 均 Done） |
| 单元测试 | `pnpm test` | **bedrock 6 文件 49/49 通过；web 5 文件 52/52 通过**；api 无测试文件 |
| 生产构建 | `pnpm build` | 通过（web `dist` 构建成功，仅既有 chunk 体积提示） |
| Biome lint | `pnpm exec biome lint <本阶段改动 22 个文件>` | **0 error**（全仓历史 CRLF 问题不在本阶段范围） |

### 5.2 A. 功能测试（17 项要求 → E2E 步骤映射）

| 要求 | 对应步骤 | 结果 |
| --- | --- | --- |
| 1. 新建 16×16 贴图 | A1 | 通过：默认 16×16、fit 32×（3200%）、网格开、状态「新贴图 · 未保存」 |
| 2. 新建其他支持尺寸 | A17 | 通过：32×32 保存为 `pixel_beta_32.png`，PNG 32×32 RGBA8 |
| 3. 画笔绘制 | A2 | 通过：(2,3) 写入 #34d399 精确 RGBA |
| 4. 连续拖动绘制 | A3 | 通过：x=4..10 全部着色，无断点 |
| 5. 橡皮擦清除透明像素 | A4 | 通过：擦除后 alpha=0（非白色），工具选中态正确 |
| 6. 填充 | A5 | 通过：透明区域全部填红，绿色边界像素保留（4 连通、RGBA 精确） |
| 7. 取色 | A7 | 通过：取样 #34d399 alpha 255 后自动切回画笔 |
| 8. 撤销与重做 | A6 | 通过：按钮撤销/重做恢复前后状态 |
| 9. 缩放 | A11 | 通过：按钮 32×→40×→32×；滚轮 32.00→44.51 |
| 10. 平移 | A12 | 通过：空格+拖动 (60,40) 位移误差 ≤2px；中键拖动 (-30,-20) 同理 |
| 11. 缩放后精确绘制 | A13 | 通过：重置 100% → 两次放大 2.25× 后单像素 (11,9) 精确着色，邻像素未受影响 |
| 12. PNG 上传 | A18 | 通过：`upload-test.png`、重名自动命名 `upload-test_2.png` |
| 13. 编辑已有 PNG | A19 | 通过：解码像素一致，编辑后更新原图成功 |
| 14. 更新原图 | A16 | 通过：重开后修改并「保存（更新原图）」，VFS 内容更新 |
| 15. 另存为新图 | A15 | 通过：`pixel_alpha.png` 写入，原占位图文件保持不变 |
| 16. 透明通道保留 | A8 / A15 | 通过：不透明度 128 的半透明像素保存后 PNG 字节精确为 `(255,0,170,128)`，透明孔 `(0,0,0,0)` 保留 |
| 17. 保存后重新打开像素一致 | A16 / E3 | 通过：重开逐像素一致；刷新页面（IndexedDB）后项目与像素恢复 |

补充覆盖：A8 HEX 校验 / 颜色选择器 / 不透明度；A9 键盘 Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z；A10 网格开关视觉重绘；A14 改尺寸（取消 / 缩小裁剪警告与确认 / 放大保留左上角并透明填充 / 撤销恢复裁剪像素 / 600 超限提示）。

> 说明：测试通过缩略预览 canvas 的 `getImageData` 读取像素时，半透明像素蓝色通道可能读回 169（canvas 预乘 alpha 往返的正常现象）；VFS 与导出 PNG 中的实际字节为 170，测试对字节做了精确断言（A15/B7/C1）。

### 5.3 B. 引用关系测试（9 步，全部通过）

| 步骤 | 场景与断言 | 结果 |
| --- | --- | --- |
| B1 | 两个物品（alpha_blade、beta_blade）先后绑定 `pixel_alpha.png`：共享同一 icon key `p1t_pixel_alpha`；旧占位 key 均被移除；旧占位 PNG 保留为孤儿；库显示「2 件物品引用」；无悬空引用 | 通过 |
| B2 | alpha 换绑到 `upload-test.png`：仅 alpha 变化，beta 仍指向 `pixel_alpha`；旧 key 因 beta 仍使用而保留 | 通过 |
| B3 | beta 也换绑后：`pixel_alpha` 的 key 被移除；`pixel_alpha.png` 保留为孤儿；共享 key 保留 | 通过 |
| B4 | 删除检查：`upload-test.png` 被 2 物品引用 → 无删除按钮并提示「仍有 2 件物品引用此贴图，无法删除」；零引用 `pixel_alpha.png` 二次确认后删除并清理 atlas 条目；零引用且无 atlas 的 `upload-test_2.png` 可删；无悬空引用 | 通过 |
| B5 | 清理零引用：弹窗列出 3 个孤儿 PNG（alpha_blade、beta_blade、pixel_beta_32）与 0 个失效条目；确认后删除；被引用 `upload-test.png` 保留；顶部「撤销」恢复 3 个文件，「重做」再次删除 | 通过 |
| B6 | 物品面板「替换原图」：警告列出 2 件共享物品（显示名 + identifier）；替换后 `upload-test.png` 字节与上传文件一致；两物品 icon key 不变；半透明 128 保留；两个物品预览均更新为新图 | 通过 |
| B7 | 新建 `pixel_swap.png`（含半透明像素）并通过物品面板绑定给 alpha：仅 alpha 改为 `p1t_pixel_swap`，beta 仍指向 `upload-test` | 通过 |
| B8 | beta 换绑到 `pixel_swap` 后旧 key 移除；清理零引用删除 `upload-test.png`；`pixel_swap.png` 保留；无悬空引用 | 通过 |
| B9 | 缺失贴图：把 beta 的 icon 改为未注册键 `p1t_ghost_icon` → 库出现「缺失贴图 (1)」、`未生成 PNG 文件` 说明；P0 校验报 1 个错误；详情说明「item_texture.json 中没有对应条目」；上传 PNG 修复 → 写入 `p1t_ghost_icon.png`、注册 atlas 条目、物品 icon key 不变、状态变「真实贴图」、校验恢复通过；再绑回 `pixel_swap` 并清理幽灵 PNG | 通过 |

### 5.4 E. 回归测试（全部通过）

- **E1**：P1 物品编辑器三栏布局（左「物品组件」/ 中预览 / 右「物品信息」）与贴图入口正常；物品预览 `img[src]` 为最新 `pixel_swap.png` 的 base64。
- **E2**：P0 校验面板可打开，当前项目「校验通过」。
- **E3**：自动保存到 IndexedDB，刷新页面后项目与贴图像素恢复。

---

## 6. Playwright 测试结果

- 脚本：`C:/Users/ten/AppData/Local/Temp/ux-tools/p1t_e2e.js`（`playwright-core@1.66.1` + 本机 Chromium 1223，`launchPersistentContext`，视口 1920×1080 / DPR 1 / zh-CN）。
- 运行：`node p1t_e2e.js` → **`SUMMARY 37/37 steps passed`**，`e2e-results.json` 中 `errors: []`（无 pageerror / console error）。
- 步骤：S0 建项目+两个物品；S1 初始三状态；A1–A19；B1–B9；E1–E3；D1–D2；C1–C2。
- 验证方式为真实操作：鼠标点击/拖动、键盘、滚轮、文件选择（`setInputFiles` 上传真实 PNG）、合成触摸 PointerEvent、IndexedDB 读取、下载事件 + `unzip` 解压、导入回环。
- 测试过程中发现并修复的问题：
  1. **填充栈溢出**（真实缺陷）：`floodFill` 对透明区域重复入栈，大区域填充可能不完整 → 改为 `visited: Uint8Array` 去重 + 安全入栈，并补充 512×512 单测；
  2. **修复缺失贴图后详情面板消失**（真实缺陷）：修复后资产 id 从 `unregistered:<key>` 变为 PNG 路径，`selectedAssetId` 失配 → 增加 `onRepaired(newAssetId)` 回调切换选中项；
  3. **共享替换警告只显示 identifier**（体验改进）：改为「显示名（identifier）」并让搜索也匹配显示名；
  4. 其余为测试脚本断言精度/选择器问题（canvas 预乘 alpha 读回 169、`data-pan` 取整导致锚点像素重算偏差、详情面板两个「关闭」按钮、移动端导航方式、视口切换后 Monaco 从外部 CDN 加载偶发失败），已分别修正断言/流程，非产品缺陷。
- 环境说明：项目既有 `FileContent` 在桌面宽度通过 `@monaco-editor/react` 从公共 CDN（jsdelivr）加载 Monaco；本机无头 Chromium 访问该 CDN 偶发 `ERR_CONNECTION_CLOSED`，会在控制台产生 `Monaco initialization: error: Event`。本阶段未改动 Monaco；E2E 的 B9 步骤改为在移动端文本域中完成 JSON 编辑并先离开代码页再切回桌面，避免触发该外部依赖。另有既有 `/api/cloud/auth/me` 500（未启动后端），与本阶段无关。

---

## 7. 导出包解压验证结果（C1 / C2）

C1 从最终项目状态导出 `.mcaddon`（`ux-review/p1-texture-editor/verify-p1t.mcaddon`，2864 字节），`unzip` 解压到临时目录后逐项检查：

| 检查项 | 结果 |
| --- | --- |
| PNG 存在 | `RP/textures/items/pixel_swap.png` 存在 |
| PNG 内容与画布一致 | 导出 PNG 字节与 VFS 字节完全一致；解码后全部像素与保存时画布缓冲区快照逐字节一致 |
| PNG 格式 / Alpha | RGBA8 16×16；`(1,0) = (255,0,170,128)` 半透明精确保留；`(0,0)` 白、`(15,15)` 蓝正确 |
| `item_texture.json` | 仅 1 个条目：`p1t_pixel_swap → textures/items/pixel_swap`；所有条目指向的 PNG 在包内均存在 |
| 物品 JSON icon key | `alpha_blade.json`、`beta_blade.json` 的 `minecraft:icon` 均为 `p1t_pixel_swap`，且指向 `pixel_swap` |
| 无错误旧引用 | 被删除的 `pixel_alpha.png`、`upload-test.png`、`upload-test_2.png`、`p1t_ghost_icon.png` 均未出现在包内，也无残留 atlas 条目 |
| 无误删仍被引用文件 | 仍被引用的 `pixel_swap.png` 存在且完整 |
| 孤儿 PNG 不导出 | 已被清理的占位图 `alpha_blade.png`、`beta_blade.png`、`pixel_beta_32.png` 不在包内 |

C2 回环：将导出的 `.mcaddon` 重新导入 → 项目名恢复 → 贴图库显示 `pixel_swap.png · 2 件物品引用 · 16 × 16 px` → 打开编辑器，预览像素与导出前画布逐像素一致。

---

## 8. 不同屏幕尺寸测试结果（D1 / D2）

D1 在 1920×1080、1366×768、768×1024、390×844 四个视口下分别检查贴图库与编辑器（截图见第 9 节）：

| 视口 | 编辑器对话框 | 画布区域 | 文档横向溢出 | 结果 |
| --- | --- | --- | --- | --- |
| 1920×1080 | 1280×896 | 894×735 | 无 | 三栏布局；画布真实尺寸保持 `16 × 16 px`；保存按钮可见；预览 backing 16×16；视口切换前后像素不变 |
| 1366×768 | 1280×722 | 894×561 | 无 | 同上 |
| 768×1024 | 737×896 | 383×715 | 无 | 三栏（窄侧栏）正常，工具栏可访问 |
| 390×844 | 390×844 | 388×357 | 无 | 工具栏变为顶部横向条（可横向滑动）、画布居中、属性面板在下方滚动、底栏「取消 / 保存」固定可见；触控目标 ≥36px |

- 贴图库在四个视口均无横向溢出；390px 使用底部导航（首页/创作/资源/AI/更多），资源入口可进入贴图编辑器。
- D2 合成触摸事件：单指点击在 (3,3) 准确绘制 #34d399；双指外扩 pinch 使缩放 32.0× → 64.0×（以两指中点为锚点）。
- 窗口尺寸变化不改变图像真实尺寸：四个视口下 `[data-canvas-size]` 始终为 `16 × 16 px`，预览 canvas backing 始终 16×16，像素逐字节不变。

---

## 9. 改造前后截图

目录：`ux-review/p1-texture-editor/`

| 阶段 | 文件 | 说明 |
| --- | --- | --- |
| 改造前 | `before-library-1920.png` | 旧贴图库：仅文件列表与文件名搜索 |
| 改造前 | `before-editor-1920.png` | 旧编辑器：单一画布 + 简单属性栏 |
| 改造前 | `before-editor-390.png` | 旧编辑器移动端 |
| 改造后 | `01-library-initial-1920.png` | 新贴图库初始：两个默认占位图，统计「0 真实 / 2 占位 / 0 缺失」 |
| 改造后 | `02-editor-new-1920.png` | 新建贴图三栏工作区（工具栏 / 棋盘格画布 / 属性颜色面板） |
| 改造后 | `03-resize-confirm-1920.png` | 改尺寸确认（缩小裁剪警告） |
| 改造后 | `04-library-after-first-save-1920.png` | 首次保存后：真实贴图卡片、尺寸、路径、零引用说明 |
| 改造后 | `05-editor-existing-1920.png` | 重新打开已有贴图编辑 |
| 改造后 | `06-library-shared-1920.png` | 两物品共享贴图（2 件物品引用） |
| 改造后 | `07-delete-confirm-1920.png` | 零引用贴图删除二次确认 |
| 改造后 | `08-cleanup-dialog-1920.png` | 清理零引用弹窗（列出 3 个孤儿 PNG 与数量） |
| 改造后 | `09-library-missing-1920.png` | 缺失贴图卡片（未注册图标键，红色状态） |
| 改造后 | `10-detail-missing-1920.png` | 缺失贴图详情与「修复缺失贴图」 |
| 改造后 | `11-touch-pinch-1920.png` | 触摸绘制与双指缩放后 |
| 响应式 | `responsive-library-{1920,1366,768,390}.png` | 贴图库四视口 |
| 响应式 | `responsive-editor-{1920,1366,768,390}.png` | 编辑器四视口 |

---

## 10. 尚未解决的问题

1. **Monaco 依赖公共 CDN**（既有问题，不在本阶段边界内）：离线或 CDN 不稳定时桌面代码编辑区无法加载；本阶段未改动。
2. **贴图搜索不匹配物品显示名**：贴图库搜索支持文件名/路径/atlas 键/物品 identifier 等，但未把物品中文显示名加入贴图库搜索索引（物品贴图面板已支持）；属于小的体验差异。
3. **非 RGBA8 / 隔行 PNG**：编辑器加载时回退浏览器 canvas 解码，保存时会统一输出 RGBA8 非隔行 PNG；原文件格式细节（如调色板、16 位通道）不会被保留（像素视觉结果一致）。这是规格「正确保留透明通道」下的合理取舍，但属于已知行为。
4. **超大贴图**：超过 512×512 的 PNG 可以保留在项目中并在库中显示，但编辑器拒绝加载（提示原图已保留），无法在编辑器内修改或改尺寸。
5. **`unregistered:` 缺失条目无法删除**：没有 PNG 文件的未注册图标键条目只能通过修复或给物品换绑后消失；详情中已说明原因。
6. **同屏多标签页**：依赖既有 IndexedDB 自动保存，无跨标签页冲突合并（既有架构限制）。

---

## 11. 是否影响其他模块

| 模块 | 是否受影响 | 说明 |
| --- | --- | --- |
| P0 校验器 | 未修改规则 | `packages/bedrock/src/validator.ts`、`validation/` 本阶段未改动；E2 回归通过；缺失图标键仍被校验器报错（B9 验证） |
| P1 物品编辑器布局 | 未修改 | E1 回归：三栏、预览、贴图入口均正常 |
| 物品贴图面板（`TexturePanel` / `TextureButton`） | 重写内部实现，接口不变 | `TextureButton({itemPath,onSaved})` 调用点无需改动；新增三状态展示、模式切换与影响范围说明 |
| `itemTextures.ts` | 行为增强 | `writeTexture` 增加 PNG 校验/尺寸限制；`bindItemTexture` 委托新引擎（会正确清理无引用旧 atlas key），对现有调用方是更安全的语义 |
| `itemEditor.ts` | 小幅增强 | `deleteItemFile` 清理无引用 atlas 条目；`listRegisteredItems` 增加字段，兼容原有字段 |
| 配方编辑器 / Monaco / 技术栈 | 未修改 | 无新依赖、无新 UI 框架；PNG 编解码使用浏览器内置 `CompressionStream` |
| `.mcaddon` / `.mcpack` 导入导出 | 未修改导出管线 | C1/C2 验证导出包含正确 PNG/atlas/物品引用，导入回环像素一致 |
| 撤销/重做与自动保存 | 未修改机制 | 贴图相关写操作均走 `commit`，B5 验证清理操作可整体撤销/重做；E3 验证自动保存与刷新恢复 |
| VFS / Bedrock 文件格式与目录结构 | 未修改 | 仍为 `RP/textures/items/*.png` + `RP/textures/item_texture.json` + `BP/items/*.json` |

---

## 三个明确回答

### 1. 是否完成本阶段全部目标？

**是。** 画布为核心的贴图工作区（工具栏、棋盘格画布、缩放/平移/适应/重置、坐标显示、触屏、右侧属性与颜色面板、实时缩略与 1:1 预览）、PNG 无损 Alpha 保存、改尺寸显式确认、三状态贴图库（搜索/新建/上传/编辑/另存/详情/引用物品/绑定/清理/删除/修复）、PNG → atlas → 物品 icon 的完整引用维护与影响范围提示均已实现，并通过 37 步 Playwright 实测、101 个单元测试（bedrock 49 + web 52，api 无测试文件）、typecheck、build 与改动文件 lint。

### 2. 是否存在已知数据风险？

**没有发现会导致数据损坏或悬空引用的已知风险。** 具体保障：
- 更换贴图不会自动删除任何 PNG；旧 atlas key 仅在无任何物品引用时移除；
- 删除贴图与清理零引用均先检查引用与其他 atlas 引用，并需二次确认，且整次操作可撤销；
- 半透明像素以 RGBA8 精确写入 VFS（不经 canvas 预乘往返），导出字节与画布一致；
- 改尺寸不会静默写入原图：先展示裁剪/透明填充警告，仅在点击保存时才写入项目，且可撤销。
- 已知边界（非数据损坏）：超过 512×512 的贴图不能在编辑器内编辑；非 RGBA8 PNG 保存后会规范化为 RGBA8；`unregistered:` 缺失条目只能通过修复或换绑消除。

### 3. 是否需要后续补充工作？

**本阶段不强制需要，但建议后续安排：**
1. 将 Monaco 改为本地打包或可配置 CDN，消除离线/弱网环境下桌面代码编辑不可用的问题（既有问题）；
2. 贴图库搜索补充匹配物品中文显示名；
3. 如需支持 >512 或非 RGBA8 原格式保真，可另行评估大图降采样/分块编辑与格式保留策略；
4. 可在配方编辑器改造时一并复用本次的「影响范围展示 + 二次确认 + 可撤销」交互模式。

---

*报告生成时间：2026-12-21 · 验证环境：Windows / Chromium 1223（Playwright）/ Vite dev server `http://127.0.0.1:5173/`*
