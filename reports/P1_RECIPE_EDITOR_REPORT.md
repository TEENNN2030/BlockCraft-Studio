# 第五阶段：配方编辑器可视化工作台改造报告

> 范围：将配方编辑器从「JSON 字段填写面板」改造为可视化配方构建工作台，覆盖有序合成（Shaped）、无序合成（Shapeless）、熔炼（Furnace）三类配方，复用 P0 校验器，保持 JSON 双向同步与既有数据兼容。
> 本阶段所有改动均基于 `A:\YY\BlockCraft-Studio` 工作区，验收环境为 `vite preview` 生产构建（`http://127.0.0.1:4173`）。

---

## 1. 改造前审计结果

### 1.1 入口与组件结构

- 入口：`apps/web/src/workspace.ts` 的 `recipes` 模块（`合成配方`，`matches = isRecipeFilePath`，匹配 `BP/recipes/*.json`）。
- 组件：`RecipesWorkspace.tsx` 负责列表（搜索、类型筛选、新建、JSON、删除），`RecipeEditor.tsx` 是 `Panel layout="editor"` 弹窗式编辑器。
- 物品编辑器 `ItemGuiEditor.tsx` 通过 `<RecipeEditor output={doc.identifier} onClose onSaved />` 复用它来新建配方；`recipeCount` 通过 `readRecipe(file.content).output` 统计。

### 1.2 原数据结构

- `packages/bedrock/src/recipes.ts` 使用单一扁平模型 `Recipe { kind, identifier, slots: string[], output, count, stations }`：
  - shaped：`slots` 为 9 格（含空串），读写时重新生成 `pattern`/`key`；
  - shapeless：`slots` 把材料按重复项展开，`ingredients` 的显式 `count` 被丢弃；
  - furnace：`slots[0]` 存 input，`count` 字段无实际意义，但列表与旧编辑器仍按 `× count` 展示；
  - `readRecipe` 遇未使用 key、key 数组、data 值、非 `crafting_table` 站点、无序材料总格数 > 9 时直接抛错回退 JSON。

### 1.3 功能缺陷

| # | 缺陷 | 位置 |
|---|------|------|
| 1 | 编辑已有配方时类型切换标签消失（仅 `!path` 时渲染） | 旧 `RecipeEditor.tsx` |
| 2 | 类型切换直接 `change({ kind })`，不判断数据丢失、不确认、不可撤销 | 旧 `RecipeEditor.tsx` |
| 3 | 原版材料目录硬编码 43 项、无分类、无独立数据模块、无图标 | 旧 `RecipeEditor.tsx` |
| 4 | 无序合成用有序九宫格显示，不能编辑显式 `count`、不能调整列表顺序 | 旧 `RecipeEditor.tsx` |
| 5 | 熔炼配方列表卡片显示无意义的 `× 1` | 旧 `RecipesWorkspace.tsx` |
| 6 | 未知/自定义物品 ID 无状态区分，全部显示为普通材料 | 旧 `RecipeEditor.tsx` |
| 7 | 保存无即时校验反馈与错误定位，仅在底部显示异常字符串 | 旧 `RecipeEditor.tsx` |
| 8 | 非统一工作区：无左侧配方文件导航、无保存/校验状态、无草稿撤销 | 旧 `RecipesWorkspace.tsx` |
| 9 | 恢复项目时选中配方文件会跳到「项目文件」而非配方编辑器 | `App.tsx openProject(resume)` |
| 10 | P0 校验器缺少「key 未被 pattern 引用」的检查 | `packages/bedrock/src/validation/recipeRules.ts` |

### 1.4 推荐方案（已实施）

1. Bedrock 层改为判别联合 `Recipe = ShapedRecipe | ShapelessRecipe | FurnaceRecipe`，不再用统一 `slots` 强表示三类配方。
2. `shapedPattern(slots, originalKey?)` 由网格生成压缩 pattern 与 key，保留原符号、替换/删除后不残留旧 key。
3. `recipeDocument()` 基于原始文档合并，保留顶层/配方体/description 的未知字段；不凭空添加 `count`；类型变更需显式 `allowTypeChange`。
4. `planRecipeKindChange()` 生成迁移计划（`changes`/`dropped`/`requiresConfirmation`），不修改入参。
5. 新增独立材料目录模块 `packages/bedrock/src/components/recipeMaterials.ts`（447 条、13 分类、中文名、按 Bedrock 1.21.50 校验）。
6. P0 `recipeRules.ts` 新增 `RECIPE_KEY_UNUSED` 警告（pointer 指向 `/minecraft:recipe_shaped/key/<符号>`）。
7. Web 端新增 `apps/web/src/components/recipe-editor/` 子组件与 `recipeEditorUtils.ts`，在统一工作区内实时调用 `validateProject` 做草稿校验。
8. `RecipesWorkspace` 列表修复熔炼 `×1` 展示；`projectStore.saveRecipe` 透传 `WriteRecipeOptions`；`App.openProject(resume)` 识别配方路径进入 `recipes/edit`。

---

## 2. 设计与技术实现说明

### 2.1 统一配方工作区

- `RecipeEditor.tsx` 重写为工作区组件，支持两种形态：
  - `variant="workspace"`：由 `RecipesWorkspace` 在 `section === "create" | "edit"` 时全屏渲染（不再是弹窗）；
  - `variant="panel"`（默认在传入 `output` 时）：保持 `Panel layout="editor"` 外壳，兼容 `ItemGuiEditor` 的「为此物品新建配方」调用，`ItemGuiEditor` 无需修改。
- 头部（`[data-recipe-header]`）固定包含：
  - 返回配方列表、文件名与完整路径、当前类型文字；
  - 保存状态（`未保存的更改` / `已保存` / `待保存` / `尚未保存` / `保存失败`）与校验状态（错误数 / 警告数 / 校验通过）；
  - 配方标识符输入、编辑器内撤销/重做；
  - **`TypeSwitch` 始终可见**（含编辑已有配方）；
  - `JSON 预览`（折叠展示生成文档）、`JSON 编辑`（跳转 Monaco 文件编辑，仅在已有路径时出现）、`保存配方`。
- 布局：
  - `xl`（≥1280）及以上：左栏配方文件列表（`[data-recipe-file-list]`，显示类型图标、标识符/路径、当前高亮、新建按钮）；中栏结构编辑区 + 保留字段提示 + 校验面板 + JSON 预览；右栏材料选择器与「产物与属性」。
  - `lg`（1024–1279）：左栏隐藏，中栏 + 右栏并排。
  - `<lg`（≤1023）：结构编辑区与材料/属性分栏通过 `结构与校验` / `材料与属性` 两个标签切换；点击材料格/材料槽/原料/产物自动切到材料分栏，选完材料后回到结构分栏。
- 草稿状态与历史：
  - 本地 `draft` + `baseline` 比较得出 dirty；保存成功后写回 store（全局撤销/自动保存/历史版本沿用原机制）；
  - 本地 `past`/`future` 支持工作区内撤销/重做（最多 50 步），类型切换、网格尺寸调整、材料编辑都可撤销；
  - 未保存关闭/切换文件/新建配方均弹出 `window.confirm` 确认，不污染原文件。
- 类型切换：
  - `planRecipeKindChange` 无损转换直接应用并显示迁移说明（`[data-recipe-kind-notice]`）；
  - 有损转换弹出确认面板（`[data-kind-change-confirm]`），列出 `dropped` 与 `changes`；取消不改变草稿；确认后可撤销；
  - 保存时仅当已有配方类型改变才传 `allowTypeChange: true`，不会破坏其他配方数据。

### 2.2 三类配方结构编辑

- **Shaped（`ShapedEditor.tsx`）**
  - 1×1 / 2×2 / 3×3 网格尺寸切换；缩小且会清除已有材料时弹出确认（`[data-grid-shrink-confirm]`）；
  - 每格显示材料图标、名称、短 ID；空格显示虚线加号；单格右上角清空按钮；支持「清空网格」；
  - 每格带 `data-cell-state`（`project` / `vanilla` / `custom` / `unknown` / `invalid` / `empty`）；
  - 下方实时展示 `pattern` 与 `key` 映射（`[data-pattern-json]`、`[data-key-map]`），由真实 `recipeDocument`/`shapedPattern` 生成，保证 pattern 中非空字符与 key 一一对应、无未引用 key；替换材料后旧 key 自动消失；
  - 输出使用独立 `OutputPreviewCard`，显示图标、名称、ID、状态徽章与 `× count`，数量在属性面板编辑（1–64）。
- **Shapeless（`ShapelessEditor.tsx`）**
  - 独立材料槽列表（`<ol>`），支持添加、删除、替换、上移/下移显示顺序；每个材料槽可单独设置数量（显式 `count`，为 1 时省略字段）；
  - 统计区区分：`输入材料数量`、`材料种类数量`、`配方输出数量`；
  - 输出独立 `OutputPreviewCard`；JSON 保持 `ingredients` 顺序与显式 `count`，不转换为其他结构。
- **Furnace（`FurnaceEditor.tsx`）**
  - 独立「熔炼原料 → 熔炼产物」结构，显示图标与 ID，固定产出 1 个；
  - 设备标签（`tags`）在属性面板编辑，支持 `furnace` / `blast_furnace` / `smoker` / `campfire` / `soul_campfire` 及已有未知标签；
  - **不渲染输出数量字段**，界面与列表均不再出现 `× 1`；JSON 不写 `result`/`count`；
  - 明确说明 Bedrock 熔炼配方没有自定义熔炼时间字段（当前项目数据模型也不支持），不做伪字段。
- **产物与属性 Inspector**：产物 ID 输入、产物状态卡片（`data-output-status`）、数量（仅合成类）、熔炼设备标签、材料提示。
- **材料选择器（`MaterialPicker.tsx`）**：搜索 ID/中文名、分类筛选（全部来源/项目物品/13 个分类）、项目物品与已知原版分组、项目真实贴图或分类占位图、自定义 ID 输入与状态卡片；五种来源严格区分：
  - `project`（项目物品，emerald）
  - `vanilla`（已知原版，sky）
  - `custom`（格式有效但不在项目/目录，amber）
  - `unknown`（`minecraft:` 开头但未收录，amber，明确提示无法确认）
  - `invalid`（格式错误，red，禁止使用）
- **校验与定位**：
  - `validateRecipeDraft(snapshot, path, draft)` 在临时 VFS 副本中写入草稿并调用现有 `validateProject`，只保留当前配方文件与重复 ID 问题，与导出校验完全同源；
  - `RecipeIssues` 展示错误/警告/提示与字段路径，点击问题通过 `issueFocusTarget` 定位并高亮：材料格（shaped key 问题按符号找到对应物品格）、材料槽、网格、原料、产物、数量、标识符、熔炼设备；
  - 错误阻止导出（沿用 `exportGuard`），警告可确认继续，提示不阻止编辑。

### 2.3 数据安全与兼容

- 打开已有配方不写文件；只有点击「保存配方」才调用 `writeRecipe`；
- `recipeDocument` 以原始 JSON 为基底合并，保留顶层未知字段、配方体未知字段、description 额外字段；
- 复杂结构（key 数组、`data`、标签、多字符 key、未使用 key、非 `crafting_table` 站点、无序材料总格数 > 9、对象形式熔炼 input 等）仍由 `readRecipe` 抛错并回退 JSON 编辑，不静默重写；
- 工作区显示 `[data-preserved-fields]` 提示将要保留的未知字段；
- JSON 双向同步：可视化保存写回保留字段；Monaco 修改后返回配方列表/编辑器立即反映新数据；
- 未改动物品编辑器、贴图编辑器、Monaco 本地化与 `.mcaddon` 打包逻辑；仅对 `ItemGuiEditor` 使用的 `RecipeEditor` props 做向后兼容。

---

## 3. 改动文件清单

### 新增

| 文件 | 说明 |
|------|------|
| `packages/bedrock/src/components/recipeMaterials.ts` | 独立材料目录数据模块（447 条、13 分类） |
| `packages/bedrock/test/recipes.test.ts` | 配方模型/目录/迁移/校验 28 项单元测试 |
| `apps/web/src/components/recipe-editor/recipeEditorUtils.ts` | 材料状态分类、筛选、网格、统计、草稿校验、issue 定位、保留字段等工具 |
| `apps/web/src/components/recipe-editor/MaterialIcon.tsx` | 项目真实贴图 / 分类占位图 / 未知与无效占位图标 |
| `apps/web/src/components/recipe-editor/MaterialBadge.tsx` | 来源状态徽章 |
| `apps/web/src/components/recipe-editor/MaterialPicker.tsx` | 材料选择器（搜索/分类/项目/原版/自定义 ID） |
| `apps/web/src/components/recipe-editor/TypeSwitch.tsx` | 始终可见的配方类型切换 |
| `apps/web/src/components/recipe-editor/ShapedEditor.tsx` | 有序合成网格 + pattern/key 预览 |
| `apps/web/src/components/recipe-editor/ShapelessEditor.tsx` | 无序合成材料槽列表 + 三项统计 |
| `apps/web/src/components/recipe-editor/FurnaceEditor.tsx` | 熔炼结构（无输出数量） |
| `apps/web/src/components/recipe-editor/OutputPreviewCard.tsx` | 合成类产物卡片 |
| `apps/web/src/components/recipe-editor/RecipeIssues.tsx` | 草稿校验问题列表与定位入口 |
| `apps/web/test/recipeEditorUtils.test.ts` | Web 端 22 项单元测试 |
| `P1_RECIPE_EDITOR_REPORT.md` | 本报告 |
| `ux-review/p1-recipe-editor/` | 验收测试包、脚本、结果 JSON、导出样本与四种尺寸截图 |

### 修改

| 文件 | 说明 |
|------|------|
| `packages/bedrock/src/recipes.ts` | 重写为判别联合模型；新增 `shapedPattern`/`planRecipeKindChange`/`allowTypeChange`/`recipeIdentifierId`；`recipeDocument` 保留未知字段、不凭空加 count；`readRecipe` 严格识别复杂结构 |
| `packages/bedrock/src/validation/recipeRules.ts` | 新增 `RECIPE_KEY_UNUSED` 警告（该文件属前序 P0 未提交工作，见第 10 节） |
| `packages/bedrock/src/index.ts` | 导出 `recipeMaterials`（仅本阶段新增导出行进入提交） |
| `apps/web/src/components/RecipeEditor.tsx` | 重写为统一配方工作台（工作区/弹窗双模式） |
| `apps/web/src/components/RecipesWorkspace.tsx` | 工作区嵌入、熔炼卡片不显示 `×1`、卡片预览适配三类模型 |
| `apps/web/src/store/projectStore.ts` | `saveRecipe` 增加可选 `WriteRecipeOptions` 透传（仅本阶段相关 hunk 进入提交） |
| `apps/web/src/App.tsx` | 恢复项目时配方文件进入 `recipes/edit`（仅本阶段相关 hunk 进入提交） |

---

## 4. 材料目录数据来源与覆盖范围

- **数据来源**：`https://raw.githubusercontent.com/PrismarineJS/minecraft-data/master/data/bedrock/1.21.50/items.json`（Bedrock 1.21.50 物品清单，1788 条），逐条核对本目录所有 ID 均存在于该清单；名称、分类为人工整理的中文常用名称与 13 个分类。
- **覆盖范围**：447 条（去重后 447 个唯一 ID），仅覆盖常用合成材料/工具/武器/方块/食物等，**不是完整原版物品注册表**，不声称覆盖全部原版物品。分类分布：
  - 木材与树苗 37、石材与矿石方块 38、金属与矿物 33、宝石与晶体 23、生物掉落物 27、植物与农作物 43、食物与饮品 38、工具与实用物品 37、武器与弹药 11、盔甲与防具 27、红石与机械 23、建筑方块与装饰 87、杂项材料 23。
- **命名修正**：按 Bedrock 实际 ID 修正 Java 习惯写法，例如 `hardened_clay`（非 terracotta）、`noteblock`、`golden_rail`、`snow`、`brick_block`、`red_nether_brick`、`frame`、`waterlily`、`slime`、`fence_gate`、`wooden_door`、`trapdoor`、`small_dripleaf_block`、`azalea_leaves_flowered`、`empty_map`、`bed`、`banner`、`wooden_button` 等；移除了清单中不存在的 `white_bed`、`red_bed`。
- **资源复用**：项目物品使用项目自身 `iconBase64` 真实贴图（`[data-material-texture="project"]`）；原版目录不引入网络图片，统一使用分类语义图标作为明确占位（`[data-material-texture="placeholder"]`，带 title 说明），未知/自定义/无效 ID 使用独立图标与徽章。
- **版本说明**：目录按项目当前 `TARGET_BEDROCK_VERSION = 1.21.50` 校验；材料条目在 `recipeMaterials.ts` 中与 UI 完全分离。

---

## 5. Shaped / Shapeless / Furnace 三类测试结果

自动化结果见 `ux-review/p1-recipe-editor/e2e-core-results.json`（Playwright 真实 Chromium）。

| 组 | 覆盖内容 | 结果 |
|----|----------|------|
| A 有序合成（Shaped） | 新建、2×2、3×3、替换材料、清空单格、清空网格、pattern/key 一致且无未引用 key、项目物品真实贴图、输出与数量、保存后重开、JSON 结构 | 24/24 通过 |
| B 无序合成（Shapeless） | 独立材料槽、添加/删除/替换、上移顺序、三项统计（输入总数/种类数/输出数量）、输出独立展示、保存后重开、`ingredients` 顺序与显式 `count` 保留 | 18/18 通过 |
| C 熔炼（Furnace） | 独立结构、设置原料/产物、自动配方 ID、设备标签增删、空设备即时 P0 报错、界面与卡片均无 `×1`、保存后重开、JSON 无 `result`/`count` | 17/17 通过 |
| D 材料选择器 | 按 ID/中文名/项目物品中文名搜索、分类筛选、项目物品筛选、原版占位图、项目真实贴图、未收录原版 ID、自定义 ID、格式错误 ID、未保存状态、未保存关闭确认 | 19/19 通过 |
| E 类型切换 | 已有配方切换入口始终可见、不兼容转换确认与丢失清单、取消、确认迁移、迁移后未知字段处理、撤销恢复原符号与原数据、兼容转换无需确认、撤销、原文件未被破坏 | 12/12 通过 |
| F 回归 | P0 校验面板、物品编辑器、贴图编辑器、Monaco JSON 编辑、JSON 双向同步、全局撤销/重做、自动保存 IndexedDB、`.mcaddon` 导出内容与未识别字段保留、历史版本恢复 | 15/15 通过 |

**合计：105/105 通过。**

---

## 6. P0 校验联动结果

- 草稿校验 `validateRecipeDraft` 直接复用 `validateProject`，未复制独立规则；校验问题与导出校验一致。
- 新增规则：`RECIPE_KEY_UNUSED`（warning，`pointer = /minecraft:recipe_shaped/key/<符号>`），在 `recipes.test.ts` 与 `recipes.ts` 测试中覆盖。
- 已验证的联动场景：
  - 空网格：`RECIPE_PATTERN` 错误即时出现；
  - 无效产物 ID：`RECIPE_ITEM_ID` 定位到产物字段；
  - 重复配方 ID / 新建文件名冲突：映射到当前草稿文件与 `description/identifier`；
  - 熔炼缺少 input：`RECIPE_FURNACE_FIELD` 定位到熔炼原料；
  - 熔炼 tags 为空：`RECIPE_TAGS` 即时出现，重新勾选设备后恢复；
  - 自定义 ID `otherpack:magic_dust`：`RECIPE_ITEM_REFERENCE` 警告，点击问题高亮对应材料格（shaped key 符号 → 材料格）；
  - 未知原版 ID `minecraft:not_a_real_item_xyz` 通过格式校验但不伪装成已知原版，状态为 `unknown`。
- 导出守卫未改动：错误阻止导出，警告可确认继续。

---

## 7. Playwright 测试结果

- 核心验收脚本：`ux-review/p1-recipe-editor/scripts/p5_e2e_core.js`（A–F，1920×1080，真实 Chromium `chrome-win64/chrome.exe`）
  - 结果：**105/105 通过**（A 24、B 18、C 17、D 19、E 12、F 15）
  - 页面运行时错误：各组均 `0`。
- 响应式验收脚本：`ux-review/p1-recipe-editor/scripts/p5_e2e_responsive.js`
  - 结果：**30/30 通过**（1920×1080、1366×768、768×1024、390×844 各 6–9 项）
  - 检查项：列表/工作区无横向溢出（`documentElement.scrollWidth`、`body.scrollWidth`、编辑器 `scrollWidth`）、头部保存/类型切换/返回/标识符按钮在视口内、宽屏三栏可见、窄屏分栏切换、材料选择器未被遮挡（`elementFromPoint` 命中选择器）、窄屏点格子→选材料→返回结构的完整流程。
- 导出样本：`ux-review/p1-recipe-editor/export-p5.mcaddon`（F 组导出，经 `unzip -p BP/recipes/alpha_sword.json` 验证包含最新数量与全部未知字段）。
- 测试用验收包：`ux-review/p1-recipe-editor/verify-p1r.mcaddon`（在 `addon-x` 基础上新增 `alpha_sword.json` 含未知字段、`beta_mix.json` 无序显式 count、`alpha_smelt.json` 熔炼双设备）。

---

## 8. 工程检查结果

| 命令 | 结果 |
|------|------|
| `pnpm typecheck` | 通过（bedrock / api / web 全部 Done） |
| `pnpm test` | 通过：bedrock 7 文件 77 项（含 `recipes.test.ts` 28 项）；web 7 文件 79 项（含 `recipeEditorUtils.test.ts` 22 项） |
| `pnpm build` | 通过；产物包含 `index-*.js` 760.30 kB、`monaco-editor.js` 4,124.19 kB、Monaco CSS 191.53 kB 等 |
| 本阶段文件 `pnpm exec biome lint` | 通过（19 个文件，0 error / 0 warning） |

> 说明：`pnpm lint`（全仓 `biome check .`）仍受仓库历史 CRLF 文件影响，沿用前序阶段做法只对本阶段新增/修改文件运行 lint。

---

## 9. 四种屏幕尺寸截图

位于 `ux-review/p1-recipe-editor/`：

- 1920×1080：`responsive-1920x1080-list.png`、`responsive-1920x1080-editor.png`
- 1366×768：`responsive-1366x768-list.png`、`responsive-1366x768-editor.png`
- 768×1024：`responsive-768x1024-list.png`、`responsive-768x1024-editor.png`、`responsive-768x1024-inspector.png`
- 390×844：`responsive-390x844-list.png`、`responsive-390x844-editor.png`、`responsive-390x844-inspector.png`

---

## 10. 已知问题与未覆盖范围

1. **前序阶段未提交文件**：P0 校验系统、P1 物品编辑器、P1 贴图编辑器改动在本阶段开始前仍处于未提交状态。为保证「独立 commit」，本阶段提交只包含第五阶段自身文件与共享文件的第五阶段 hunk；`packages/bedrock/src/validation/recipeRules.ts`（含本阶段新增的 `RECIPE_KEY_UNUSED` 警告）属于前序未跟踪的 `validation/` 目录，**未纳入本阶段提交**，随工作区保留。因此单独检出本提交时，依赖 P0 校验器新规则的测试需在前序 P0 提交完成后才能全部通过。
2. **全仓 lint**：仓库历史文件存在 CRLF/格式问题，`pnpm lint` 全仓仍会报错；本阶段仅验证本阶段文件 lint 通过。
3. **材料目录非完整注册表**：447 条常用材料按 Bedrock 1.21.50 清单校验，未收录的原版 ID 会明确标记为「未收录的原版 ID」，不会伪装为已知原版；后续可继续扩充数据模块。
4. **熔炼时间字段**：Bedrock 熔炼配方数据模型没有自定义熔炼时间字段，界面明确说明并仅提供设备标签编辑，不添加伪字段。
5. **复杂配方结构**：含 key 数组、`data`、标签、多字符 key、未使用 key、非 `crafting_table` 站点、无序材料总格数 > 9、对象形式熔炼 input、多配方键的文件仍回退 JSON 编辑；这是有意的数据安全边界。
6. **物品编辑器的配方计数**：`ItemGuiEditor` 的 `recipeCount` 仍基于 `readRecipe`，无法解析的复杂配方不会被计入；本阶段未修改物品编辑器。
7. **节点式编辑器 / 完整物品数据库 / 战利品表等模块**：按设计原则未实现，未引入新 UI 框架。
8. **弹窗模式**：从物品编辑器新建配方仍以 `Panel layout="editor"` 弹窗打开（保持旧交互兼容），工作区模式为全屏三栏。

---

## 11. 独立 Git commit

- 提交信息：`feat(web): rebuild recipe editor as visual workspace`
- 提交范围：第 3 节所列本阶段新增文件、`recipes.ts`、`RecipeEditor.tsx`、`RecipesWorkspace.tsx`，以及 `index.ts` / `projectStore.ts` / `App.tsx` 中仅属于第五阶段的 hunk；证据目录 `ux-review/p1-recipe-editor/` 与报告一并提交。
- 不包含：前序阶段未提交的物品/贴图/校验改动（`ItemArt.tsx`、`ItemGuiEditor.tsx`、`Panel.tsx`、`PixelEditor.tsx`、`TexturePanel.tsx`、`TexturesWorkspace.tsx`、`ValidationPanel.tsx`、`index.css`、`packages/bedrock/src/components/{itemCatalog,itemEditor,itemTextures,itemRename,textureAtlas,textureLibrary}.ts`、`packages/bedrock/src/{types,validator}.ts`、`packages/bedrock/src/validation/`、前序测试与报告等）。

---

## 12. 最终验收标准核对

- [x] 三类配方（Shaped / Shapeless / Furnace）均有独立清晰的可视化编辑体验
- [x] 已有配方类型切换入口始终可见
- [x] Shaped 的 pattern 与 key 始终一致，替换/删除材料不残留无引用 key
- [x] Shapeless 使用独立材料列表，可添加/删除/替换/调整顺序/设置显式数量
- [x] Furnace 不显示不合理的输出数量（界面与列表均无 `×1`），JSON 不写 `result`/`count`
- [x] 材料选择器支持按 ID/中文名搜索、分类筛选、项目物品、原版目录、自定义 ID
- [x] 未知物品 ID 明确标记，不伪装为有效已知材料（`project`/`vanilla`/`custom`/`unknown`/`invalid` 五态）
- [x] 配方校验复用 P0 校验器（`validateProject`），未复制独立规则
- [x] JSON 双向同步正常（Monaco ↔ 可视化），未知字段与自定义结构得到保留
- [x] 自动保存、全局撤销/重做、编辑器内撤销/重做、历史版本正常
- [x] `.mcaddon` 导入导出正常，导出内容包含最新配方与未识别字段
- [x] 响应式测试通过（1920×1080 / 1366×768 / 768×1024 / 390×844，无横向溢出、选择器不被遮挡、按钮可达）
- [x] 类型检查、测试（bedrock 77 + web 79）和构建通过
- [x] 本阶段独立 Git commit 已创建
