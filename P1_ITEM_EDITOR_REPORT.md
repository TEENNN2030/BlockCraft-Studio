# P1 物品编辑器交互改造 · 交付报告

> 项目：`A:/YY/BlockCraft-Studio`（MC Addon Studio）
> 范围：仅物品编辑器（`ItemGuiEditor` 及其子组件、引擎重命名能力）；未改动贴图编辑器、配方编辑器。
> 目标：让用户感觉自己正在编辑一个 Minecraft 物品，而不是在填写一份 JSON 数据表。

---

## 1. 改造前后对比

| 维度 | 改造前（P0 阶段的 GUI 编辑器） | 改造后（P1 三栏工作区） |
| --- | --- | --- |
| 页面结构 | 单列长表单：物品信息（名称、标识符、分类、贴图、配方）与所有组件表单上下堆叠，组件一多就变成一张很长的表单 | 三栏工作区：左「物品组件」面板 / 中「物品预览」/ 右「Inspector」，各栏独立滚动 |
| 视觉中心 | 没有物品形象，用户面对的是输入框列表 | 中间是物品卡：图标/占位图 + 显示名 + `namespace:id` + 英文名 + 稀有度着色 + Minecraft 风格游戏内提示预览（tooltip）+ 属性摘要 |
| 组件管理 | 每个已添加组件直接展开成表单；添加组件入口在表单中间 | 左栏按目录分类分组列出已添加组件（含一行摘要、状态圆点、行内移除），顶部「添加组件」打开带搜索 + 分类筛选的选择器；已添加的组件在选择器里显示「已添加」且不可重复添加 |
| 属性编辑 | 所有组件都是同一种堆叠表单 | Inspector 按选中组件动态渲染：数值 → 数字输入（带单位、范围提示、必填标记、错误红框）、布尔 → 开关（已开启/已关闭）、枚举 → 下拉、字符串 → 文本框、对象组件 → 逐字段分区（divide-y，非卡片堆叠）；未识别组件只读展示原始 JSON 并提供「在 JSON 中编辑」 |
| 物品身份 | 名称/标识符/分类/贴图/配方散落在长表单顶部 | 头部身份信息集中：预览卡展示图标、名称、`namespace:id`、分类；点「编辑名称与标识符」或未选中组件时，Inspector 显示「物品信息」面板（显示名称、标识符、创造栏分类、贴图、合成配方） |
| 标识符修改 | 只能改字符串，文件名/语言键/配方引用不会联动 | 「标识符」区域点「修改」→ 命名空间 + 物品 ID 双输入 + 实时预览 + 格式校验；保存后同步重写文件路径、`description.identifier`、`display_name` 语言键、`zh_CN.lang` / `en_US.lang` 与配方中的物品引用，并更新选中路径 |
| 校验呈现 | 仅在底部校验面板/顶部按钮看到数量 | 三级联动：左栏组件状态点（红/黄/灰）→ Inspector 字段级错误（`aria-invalid` + 红框 + 错误标题/说明/建议）→ 预览卡下方「此物品的校验提示」列表（可点击跳转到对应组件或身份信息）→ 底部「校验通过 / N 个错误 / N 个警告」；规则完全复用 P0 的 `validateProject` / `itemCatalog`，未新增重复规则 |
| 删除组件 | 直接删除 | 列表行或 Inspector 右上角移除按钮 → 确认对话框（提示可撤销）→ 删除 → 撤销/重做可恢复 |
| 窄屏 | 单列表单，可滚动但很长 | 中栏预览始终保留；<1280px 左栏收入「组件」抽屉；<768px 右栏收入「属性」抽屉；工具栏显示当前选中组件名，Esc 关闭抽屉 |
| 视觉语言 | 通用后台表单（大量卡片、边框、输入框） | 工具型布局：左/右栏以细分隔线分区，中间为唯一的大圆角预览卡（稀有度色晕 + 点阵背景），无卡片堆叠、无渐变按钮、无多余阴影；仅用 emerald 作为选中/主操作强调色 |

改造前（1920）：`ux-review/p1-item-editor/before-1920.png`（长表单，物品没有形象）

![before 1920](ux-review/p1-item-editor/before-1920.png)

改造后（1920，身份信息 + 物品预览 + 三栏）：

![after 1920](ux-review/p1-item-editor/01-desktop-identity.png)

改造后（1920，选中「稀有度名称颜色」并设为史诗：Inspector 显示枚举下拉，tooltip 名称变为紫色）：

![after component 1920](ux-review/p1-item-editor/05-enum-rarity-epic-1920.png)

改造后（1920，输入 777 后的字段级错误 + 预览校验提示 + 左栏错误状态点）：

![invalid 777](ux-review/p1-item-editor/13-invalid-stack-777-1920.png)

---

## 2. 新的交互流程说明

### 2.1 三栏工作区

- **左栏 · 物品组件面板**（`ComponentPanel.tsx`，≥1280px 固定显示，宽 16.5rem）
  - 头部：标题 + 已添加数量 + 主按钮「添加组件」。
  - 搜索框「筛选组件名称、用途或 ID」：匹配中文名、组件 ID、用途说明、分类名和当前值摘要。
  - 分组列表：按 `itemCatalog` 分类排序（基础属性 → 战斗伤害 → 食物消耗 → 穿戴与工具 → 外观特效 → 交互行为 → 其他/未识别），组头可折叠。
  - 每个组件行：状态圆点（`存在错误` / `存在警告` / `正常`）+ 组件中文名 + 一行摘要（如 `25 点`、`最大耐久值 1200 点`、`开启`）+ 行内移除按钮。
  - 身份类组件 `minecraft:icon` / `minecraft:display_name` 不作为普通组件列出（由物品身份面板统一管理），因此计数为「属性组件」数量。
- **中栏 · 物品预览**（`ItemPreview.tsx`，自适应宽度，最大 48rem 居中）
  - 物品卡：176px 图标块（真实贴图或按组件类型选择的像素占位图 + 「默认占位图 / 缺少贴图」徽标）、创造栏分类徽标、显示名、`identifier`、英文名、「编辑名称与标识符」按钮；背景使用稀有度色调的径向光晕 + 点阵纹理。
  - 游戏内提示预览：Minecraft 风格的深紫底、紫边 tooltip，名称按稀有度着色（普通白 / 罕见黄 / 稀有青 / 史诗紫），下方为战斗属性（绿 `#55ff55`）与普通属性（灰 `#aaaaaa`）行，以及特性标签行。
  - 属性摘要：`dl` 网格展示攻击伤害、最大耐久、最大堆叠、饥饿回复、护甲值、附魔亲和、冷却时间、燃烧时长、使用耗时、稀有度。
  - 此物品的校验提示：仅展示当前物品的问题，按错误 → 警告 → 提示排序，点击可跳转到对应组件或身份面板。
- **右栏 · Inspector**（宽 23rem，≥768px 固定显示）
  - 未选中组件（或点击预览「编辑名称与标识符」）：显示 `IdentityInspector`「物品信息」——显示名称（中文/英文，写入 `.lang`）、标识符（查看/修改）、创造栏分类、贴图入口（复用 `TextureButton`）、合成配方入口（复用 `RecipeEditor`）、身份相关校验提示。
  - 选中组件：显示 `ComponentInspector`——组件标题、分类徽标、`minecraft:*` ID、一句话用途、移除按钮；下方按字段渲染编辑控件。

### 2.2 组件交互链路

1. 点击「添加组件」→ 打开选择器（`ComponentPicker.tsx`，原生模态 `Panel layout="picker"`，搜索框自动聚焦）。
2. 选择器按分类展示未在物品上的组件卡片：中文名、默认值预览（如「默认 10 点」「默认关闭」）、组件 ID、用途说明、「添加」按钮；支持关键词搜索 + 分类筛选（全部 / 基础属性 / 战斗伤害 / 食物消耗 / 穿戴与工具 / 外观特效 / 交互行为）。
3. 点击「添加」→ 使用目录默认值写入组件（不覆盖已有组件）→ 关闭选择器 → 自动选中新组件 → Inspector 立即显示其表单 → 预览与 JSON 同步更新。
4. 对已添加的组件：选择器卡片显示「已添加」（aria-label「查看已添加的 X」），点击只跳转选中，不会重复添加；左栏组件行直接点击即选中。
5. 修改属性：数字输入在输入合法数字时即时提交（非法输入保留草稿、失焦回填），布尔开关点击切换，枚举下拉选择即提交，字符串逐字提交；每次提交走 `setItemComponentValue`（沿用原有 store / 撤销栈 / 650ms 合并 / 自动保存 / 历史记录）。
6. 移除组件：左栏行内垃圾桶或 Inspector 右上角垃圾桶 → 确认对话框「确定移除「X」吗？移除后可在顶部点击撤销恢复。」→ 确认后删除并回到物品信息；顶栏撤销/重做可恢复。

### 2.3 Inspector 按组件类型的差异化渲染

| 字段类型 | 控件 | 附加信息 |
| --- | --- | --- |
| `integer` / `number` | `<input type="number">`（整数用 `inputMode=numeric`，step 取字段定义）+ 单位后缀 | 右上角范围提示（如 `范围 0–32767 点`）、必填徽标、描述、字段级错误（红框 + `aria-invalid` + IssueLine） |
| `boolean` | `role="switch"` 按钮（已开启/已关闭 + 状态点） | 描述 |
| `enum` | `<select>`（使用目录中的中文选项标签） | 范围提示不适用，保留描述与错误 |
| `string` | 文本输入（placeholder 来自字段定义） | 描述与错误 |
| 对象组件（如 `minecraft:durability`、`minecraft:food`） | 每个字段一个 `FieldEditor`，以 `divide-y` 分隔，不嵌套卡片 | 逐字段错误、必填标记（`max_durability`、`nutrition`、`wearable.slot` 等） |
| 未识别组件 | 只读说明 + 格式化 JSON `<pre>` + 「在 JSON 中编辑」按钮（切到 JSON 视图） | 顶部展示组件级校验提示 |

字段级错误与组件级错误去重：已知组件的字段错误只显示在对应输入下方；仅当问题不在任何字段上（例如对象组件整体类型错误）时才显示在 Inspector 顶部的提示块。

### 2.4 物品身份与标识符重命名

- 显示名称：中文/英文输入实时调用 `patchItemMeta`；若物品缺少 `minecraft:display_name`，引擎会自动补上 `{ "value": "item.<ns>:<id>.name" }`，保证改名在游戏内生效（`itemEditor.ts` 的 `updateItemMeta`）。
- 标识符：点击「修改」进入编辑态（命名空间 / 物品 ID 两个输入 + 新标识符实时预览 + 影响范围说明）。前端先校验格式（命名空间 2–32 位小写字母/数字/下划线、字母开头、不能为 `minecraft`；物品 ID 小写字母开头、仅小写字母/数字/下划线），错误在表单内 `role="alert"` 展示；通过后调用新增的 store 方法 `renameItem`。
- `renameItemIdentifier`（`packages/bedrock/src/components/itemRename.ts`）在一次 VFS 变更中完成：
  1. 校验格式与重复（目标文件 `BP/items/<id>.json` 已存在、其它物品已使用同一 `identifier` 时报错并中止）；
  2. 重写 `description.identifier`；
  3. 若 `minecraft:display_name.value` 形如 `item.<old>.name`，改为 `item.<new>.name`；
  4. 重写 `RP/texts/zh_CN.lang`、`RP/texts/en_US.lang`（以及 BP 同名语言文件，若存在）中的旧键；
  5. 重写配方中的引用：`minecraft:recipe_shaped`（`result.item`、`key.*.item`）、`minecraft:recipe_shapeless`（`ingredients[].item`）、`minecraft:recipe_furnace`（`input` / `output`）；
  6. 写入新路径并删除旧文件；store 将 `selectedPath` 切到新路径（编辑器随之重新挂载，标题与预览更新）。
- 校验联动：若 `display_name.value` 是语言键但 `.lang` 中缺失，`validateProject` 新增 `MISSING_LANG_KEY` 警告（标题「显示名称缺少语言条目」，带建议），在身份面板「显示名称」下方与预览校验提示中可见；重命名后若语言键未同步会立即暴露，而当前实现会同步改写，所以重命名后仍保持「校验通过」。
- 脚本等其它引用不会被改写，面板内已有明确说明。

### 2.5 校验系统集成（不重复规则）

- 编辑器只消费 `useProjectStore().validation`（即 P0 的 `validateProject` 结果），不重新实现任何规则。
- `itemEditorUtils.ts` 只做「把 issue 按 pointer 归属到组件 / 字段 / 身份」的映射：
  - `componentPointer(id, field?)` 与 P0 校验器使用同一套 JSON Pointer（`/minecraft:item/components/<id>[/<field>]`，primitive 组件的 `$value` 视为组件本身）。
  - `issuesForComponent` / `issuesForField` / `issuesForIdentity`。
- 状态一致性：底部校验按钮、左栏状态点、Inspector 字段错误、预览校验提示、导出前检查（`exportGuard`）全部来自同一份 `validation`，因此「777」「字符串伤害」「负耐久」在任意位置都同时出现且导出被阻止。

---

## 3. 修改 / 新增文件清单

### 引擎（`packages/bedrock`）

| 文件 | 变更 |
| --- | --- |
| `src/components/itemRename.ts` | **新增**：`replaceRecipeItemReferences`、`renameItemIdentifier`（标识符重命名 + 文件/语言键/配方引用联动，含重复与格式校验） |
| `src/index.ts` | 导出 `itemRename.js` |
| `src/components/itemEditor.ts` | `updateItemMeta`：修改显示名且缺少 `minecraft:display_name` 时自动补 `{ value: "item.<ns>:<id>.name" }` |
| `src/validator.ts` | 新增 `hasLangKey`；`display_name.value` 为 `item.*.name` 且 zh/en 语言文件均缺失时产生 `MISSING_LANG_KEY` 警告 |
| `test/itemRename.test.ts` | **新增**：6 条测试（重命名更新文件/标识符/语言键/三种配方；仅改命名空间；同名无操作；非法命名空间/ID、目标文件重复、标识符重复、非物品路径报错；`updateItemMeta` 补 display_name；`MISSING_LANG_KEY` 警告与直接文本不警告） |

> 注：`itemCatalog.ts` 的 `required` 标记、`types.ts`、`validation/*` 属于上一阶段 P0 的改动，本阶段未再修改规则，只复用。

### 前端（`apps/web`）

| 文件 | 变更 |
| --- | --- |
| `src/components/ItemGuiEditor.tsx` | **重写**：三栏工作区编排、响应式抽屉（原生 `<dialog open data-drawer>`）、组件选择/添加/移除确认、身份面板与组件 Inspector 切换、移动端工具栏、Esc 关闭抽屉、配方编辑入口 |
| `src/components/item-editor/itemEditorUtils.ts` | **新增**：身份组件判定、JSON Pointer 构造、issue 归属、字段读写、摘要/范围提示格式化、分类分组、稀有度配色、预览属性与特性推导 |
| `src/components/item-editor/ItemPreview.tsx` | **新增**：物品卡、游戏内提示预览、属性摘要、物品校验提示列表 |
| `src/components/item-editor/ComponentPanel.tsx` | **新增**：左栏组件列表（分组/折叠/筛选/状态点/行内移除/空状态） |
| `src/components/item-editor/ComponentPicker.tsx` | **新增**：添加组件选择器（搜索、分类、默认值预览、已添加状态、防重复） |
| `src/components/item-editor/ComponentInspector.tsx` | **新增**：按字段类型渲染的数字/布尔/枚举/字符串编辑控件、必填与范围提示、字段级错误、未识别组件只读 JSON |
| `src/components/item-editor/IdentityInspector.tsx` | **新增**：物品信息面板（名称、标识符重命名表单、分类、贴图、配方） |
| `src/components/item-editor/IssueLine.tsx` | **新增**：校验问题行（标题/说明/建议，按级别着色） |
| `src/components/ItemArt.tsx` | 导出 `itemIllustrationId` 供预览占位图复用；顺手把 3 处字符串拼接改为模板字符串（lint） |
| `src/store/projectStore.ts` | 新增 `renameItem(path, namespace, shortId)`：调用 `renameItemIdentifier`，提交并把 `selectedPath` 切到新路径；3 处字符串拼接改为模板字符串（lint） |
| `test/itemEditorUtils.test.ts` | **新增**：19 条单元测试（pointer、issue 归属、字段读写与回退、格式化、范围提示、分组顺序、预览属性/特性、稀有度回退） |

> 未改动：`ItemsWorkspace.tsx`（仍以 `key={selectedPath}` 挂载 `ItemGuiEditor`）、`ItemArt` 模板图、`RecipeEditor.tsx`、`TexturePanel.tsx`、`Panel.tsx`、`workspace.ts`、`App.tsx`（P0 导出逻辑保持原样）。

### 验证产物（`ux-review/p1-item-editor/`）

- 改造前审计截图：`before-1920.png`、`before-1366.png`、`before-390.png`
- 改造后截图 23 张：`01-desktop-identity.png` … `23-desktop-final.png`
- 导出验证包：`verify-p1.mcaddon`
- 测试脚本（临时目录，不随仓库提交）：`C:/Users/ten/AppData/Local/Temp/ux-tools/p1_e2e.js`、`p1_smoke.js`

---

## 4. 保留的功能

- **数据与文件结构**：未改变 `BP/items/*.json`、manifest、`item_texture.json`、`.lang`、配方的任何格式；仍通过原有 store 动作（`setItemComponentValue`、`deleteItemComponent`、`patchItemMeta`、`addItemFromTemplate`、`removeItem`）修改 VFS。
- **JSON 双向同步**：可视化修改即时写入 JSON（通过切到 JSON 视图验证）；在 JSON 中增删改组件/字段后切回可视化，预览、组件列表与 Inspector 同步反映。
- **撤销 / 重做**：组件新增、属性修改、组件删除、改名、重命名标识符、JSON 编辑均沿用原有 `commit` 历史；顶部按钮与全局快捷键不变。
- **自动保存与历史**：650ms 合并 + 600ms 防抖自动保存到 IndexedDB（游客模式）不变；`HistoryPanel`、快照恢复未受影响。
- **导入 / 导出**：`exportGuard` 导出前重新校验最新快照、Error 阻止 / Warning 确认 / Info 放行、`.mcaddon` 打包逻辑未改动；导入入口未改动。
- **原有组件编辑能力**：`itemCatalog` 中所有组件的字段都能在 Inspector 编辑（number / boolean / enum / string），包括对象组件的所有字段；未知组件仍可在 JSON 中编辑。
- **其它入口**：贴图面板（`TextureButton`）、配方新建（`RecipeEditor`）、返回物品库、可视化/JSON 切换、物品操作菜单（在项目文件中查看、删除物品）、顶部项目/历史/导入导出/AI 入口均保持可用。
- **校验规则**：完全复用 P0 的 `validateProject` 与 `itemCatalog` 字段规格，未新增/放宽/收紧任何既有规则（仅新增 `MISSING_LANG_KEY` 警告）。

---

## 5. 自动化测试结果

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（bedrock / web / api 三个包均 Done） |
| `pnpm test` | 通过：bedrock **36/36**（5 个文件，含 `itemRename.test.ts` 6 条）；web **28/28**（`exportGuard.test.ts` 9 条 + 新增 `itemEditorUtils.test.ts` 19 条）；api 无测试（passWithNoTests） |
| `pnpm build` | 通过：`dist/assets/index-*.js` 626.23 kB（gzip 196.68 kB）、CSS 55.91 kB（gzip 10.29 kB），构建 4.6s；仅保留原有的 chunk > 500 kB 提示 |
| `pnpm exec biome lint <17 个新增/修改文件>` | 0 错误（`Checked 17 files ... No fixes applied`） |

> 说明：`pnpm lint` 全仓仍会因仓库历史文件（CRLF 与既有风格问题）失败，与上一阶段结论一致；本阶段新增与修改的 17 个文件已单独 lint 清零，并顺手修复了 `ItemArt.tsx`、`projectStore.ts` 中的 6 处 `useTemplate`。`ItemGuiEditor` 的抽屉改用原生 `<dialog open>`、`ComponentPicker` 搜索框改用 `ref + useEffect` 聚焦，避免使用 lint 抑制注释。

新增单元测试覆盖点：

- `itemRename.test.ts`：重命名后文件路径、`description.identifier`、`display_name` 语言键、`zh_CN.lang`/`en_US.lang`、shaped/shapeless/furnace 三类配方引用全部更新；仅改命名空间；同名 no-op；非法命名空间、非法 ID、目标文件已存在、标识符与其它物品冲突、非物品路径均抛错且不产生副作用；`updateItemMeta` 为缺失 `display_name` 的物品补键；`MISSING_LANG_KEY` 警告在键缺失时出现、直接文本名不出现。
- `itemEditorUtils.test.ts`：`componentPointer`（含 `$value`）；`issuesForComponent` / `issuesForField` / `issuesForIdentity` 的归属与跨文件隔离；primitive 与 object 组件字段读写（保留兄弟字段、损坏数据回退到默认值且不修改默认对象）；布尔/枚举/数值+单位/缺失值格式化；摘要（primitive、object、未配置、格式异常）；范围提示（有界/无界/非数值）；身份组件判定；分组顺序与「其他 / 未识别」；`buildItemStats` 10 项属性与畸形值忽略；稀有度回退；特性标签。

---

## 6. Playwright 实测结果

环境：无头 Chromium（`playwright-core` + 本机 Chromium 1223），Vite 开发服务器 `http://127.0.0.1:5173`，游客模式（IndexedDB），全新 profile，`locale=zh-CN`。脚本 `p1_e2e.js` 共 **27 个步骤全部通过（FAILED: 0）**，页面异常 0、控制台错误 0（已过滤 API 500 与 favicon 404，实际本轮也无）。

| 步骤 | 验证内容 | 结果 |
| --- | --- | --- |
| S0 | 项目管理 → 新建项目「P1 验收工程」/ 命名空间 `p1test` | OK |
| T1 | 新建物品（食物消耗品模板，`p1_berry` / P1 浆果 / P1 Berry）→ 进入新编辑器；预览含名称、标识符、英文名；左栏 4 个属性组件；右栏「物品信息」 | OK |
| T2 | 「添加组件」→ 搜索「伤害」→ 添加「近战攻击伤害」→ 选择器关闭、计数 5、左栏摘要 `6 点`、Inspector 显示 `minecraft:damage` 与默认值 6、预览 tooltip `+6 攻击伤害` | OK |
| T2b | 重复打开选择器搜索同一组件：无「添加」按钮、仅「已添加」按钮；点击后仅选中，计数保持 5 | OK |
| T3 | 修改伤害数值 6 → 25：预览 tooltip `+25 攻击伤害`、属性摘要更新、左栏摘要 `25 点` | OK |
| T3b | 左栏筛选框输入「食物」仅剩食物属性，清空恢复 | OK |
| T4 | 添加「稀有度名称颜色」（默认 `rare`）→ 渲染为 `<select>` → 选 `epic` → tooltip `稀有度：史诗`、名称变紫 | OK |
| T4b | 添加「附魔流光特效」→ 渲染为 `role="switch"`，默认开启；点击关闭（`已关闭`、特性消失）→ 再点开启（`已开启`、特性「附魔流光」出现） | OK |
| T4c | 添加「耐久度」→ 对象组件多字段表单；`最大耐久值` 带「必填」徽标与 `范围 1–100000 点`；默认值 500；因堆叠 64 + 耐久触发 P0 警告，预览与底部均显示「警告」 | OK |
| T5 | Inspector 垃圾桶 → 确认框含「移除组件」与「耐久度」→ 确认后左栏移除、选中回到物品信息、底部恢复「校验通过」 | OK |
| T5b | 左栏行内移除「稀有度名称颜色」→ 确认 → 预览不再有史诗 → 撤销恢复 → 重做移除 → 再撤销恢复 | OK |
| T6 | 修改中文名「星辉浆果」、英文名「Starlight Berry」→ 预览、tooltip、页面标题同步 | OK |
| T6b | 标识符重命名输入 `Minecraft` → 点击保存 → 表单内 `role="alert"`「命名空间格式错误…」，数据未变 | OK |
| T6c | 改为 `p1test` / `starlight_berry` → 保存：预览与标题更新；IndexedDB 中旧文件 `BP/items/p1_berry.json` 已删除、新文件存在、`identifier` 更新、`zh_CN.lang`/`en_US.lang` 新键存在且旧键消失；底部仍「校验通过」（无 `MISSING_LANG_KEY` 警告） | OK |
| T7 | 390px 下切到 JSON 视图：`minecraft:damage=25`、`rarity=epic`、`glint=true`、无 `durability`、`display_name.value=item.p1test:starlight_berry.name` | OK |
| T7b | 在 JSON 中把伤害改为 42 并新增 `minecraft:allow_off_hand: true` → 切回可视化：预览 `+42 攻击伤害` 与特性「可放入副手」 | OK |
| T7c | 390px：工具栏「组件」打开左抽屉（列表含 JSON 新增的「允许放入副手」）→ 点「近战攻击伤害」→ 左抽屉切换为右「属性面板」且值为 42 → Esc 关闭；再开左抽屉 Esc 关闭 | OK |
| T7d | 在 JSON 中写入字符串伤害 `"abc"` → 切回可视化：预览「此物品的校验提示」显示「字段类型错误」；打开左抽屉有错误状态点；Inspector 输入框为空且 `aria-invalid=true`，显示错误标题/说明/建议；在 Inspector 输入 30 后 `aria-invalid` 移除、问题消失、预览 `+30 攻击伤害` | OK |
| T8 | 1920px：选中「最大堆叠数」输入 777 → 输入框 `aria-invalid=true`、左栏错误状态点、Inspector 显示「数值超出允许范围…建议…」、预览校验提示卡片、底部「1 个错误」 | OK |
| T8b | 点击顶部导出 → 「导出前检查」面板显示 1 个错误与「存在错误，导出已被阻止」；无任何导出按钮；0 个下载 | OK |
| T9 | 撤销 → 「校验通过」（堆叠回到 64）；重做 → 「1 个错误」；再撤销 → 「校验通过」且输入框值为 64 | OK |
| T10 | 校验通过时导出：直接触发下载 `p1test.mcaddon`（2458 字节） | OK |
| T11a | 1366×768：左/中/右三栏均可见，无横向溢出 | OK |
| T11b | 1024×768：左栏隐藏、右栏可见、「组件 8」按钮打开组件抽屉，Esc 关闭，无横向溢出 | OK |
| T11c | 768×1024：右栏可见、左栏隐藏、无横向溢出 | OK |
| T11d | 390×844：单列预览 + 「组件 / 属性」双按钮；「属性」打开属性抽屉（显示当前选中组件）；「组件」打开组件抽屉；在抽屉中点「添加组件」→ 选择器搜索「熔炉」→ 添加「熔炉燃料」→ 自动切换为属性抽屉显示 `minecraft:fuel` 与默认值 80 秒；关闭后预览出现「燃烧时长 80 秒」，无校验问题；无横向溢出 | OK |
| T11e | 回到 1920：最终预览为「星辉浆果 / p1test:starlight_berry / +30 攻击伤害 / 可放入副手 / 燃烧时长 80 秒」；IndexedDB 中 `damage=30, stack=64, rarity=epic, glint=true, allow_off_hand=true, fuel={duration:80}, display_name.value=item.p1test:starlight_berry.name`，旧文件仍不存在 | OK |

导出包 `ux-review/p1-item-editor/verify-p1.mcaddon` 解包核对（9 个条目）：

```
BP/items/starlight_berry.json
BP/manifest.json
RP/manifest.json
RP/texts/en_US.lang
RP/texts/languages.json
RP/texts/zh_CN.lang
RP/textures/item_texture.json
RP/textures/items/p1_berry.png
RP/textures/terrain_texture.json
```

`BP/items/starlight_berry.json` 中 `identifier = p1test:starlight_berry`、`display_name.value = item.p1test:starlight_berry.name`、`damage = 30`、`rarity = epic`、`glint = true`、`allow_off_hand = true`，`zh_CN.lang` 中 `item.p1test:starlight_berry.name=星辉浆果`。

### 截图清单（`ux-review/p1-item-editor/`）

| 文件 | 内容 |
| --- | --- |
| `before-1920.png` / `before-1366.png` / `before-390.png` | 改造前审计截图 |
| `01-desktop-identity.png` | 1920 新建物品后的三栏初始状态（身份面板） |
| `02-picker-1920.png` | 添加组件选择器（搜索「伤害」） |
| `03-component-added-1920.png` | 添加后自动选中，Inspector 显示数值字段 |
| `04-component-edited-1920.png` | 伤害改为 25 后的预览同步 |
| `05-enum-rarity-epic-1920.png` | 稀有度下拉选为史诗，名称变紫 |
| `06-remove-confirm-1920.png` | 移除组件确认框 |
| `07-rename-invalid-1920.png` | 标识符重命名非法命名空间报错 |
| `08-json-390.png` | 390px JSON 视图（可视化修改已写入） |
| `09-mobile-after-json-390.png` | JSON 修改后切回可视化的预览 |
| `10-mobile-components-drawer-390.png` | 390px 组件抽屉 |
| `11-mobile-inspector-drawer-390.png` | 390px 属性抽屉（选中组件） |
| `12-invalid-string-damage-390.png` | 字符串伤害在属性抽屉中的字段错误 |
| `13-invalid-stack-777-1920.png` | 777 的字段错误 + 预览校验提示 + 左栏错误点 |
| `14-export-blocked-1920.png` | 导出被阻止的「导出前检查」面板 |
| `15-1366-editor.png` | 1366 三栏 |
| `16-1024-tablet.png` / `17-1024-components-drawer.png` | 1024 两栏 + 组件抽屉 |
| `18-768-tablet.png` | 768 两栏 |
| `19-390-phone.png` | 390 单列 |
| `20-390-inspector-drawer.png` / `21-390-components-drawer.png` | 390 属性 / 组件抽屉 |
| `22-390-add-component.png` | 390 添加「熔炉燃料」后自动打开属性抽屉 |
| `23-desktop-final.png` | 回到 1920 的最终状态 |

---

## 7. 不同屏幕尺寸下的表现

| 视口 | 布局 | 行为 |
| --- | --- | --- |
| ≥1280px（1920×1080、1366×768 实测） | 三栏：`16.5rem` 组件面板 + 自适应预览 + `23rem` Inspector | 左右栏独立滚动；中栏预览居中最大 `48rem`；无横向滚动（`scrollWidth - innerWidth = 0`） |
| 768–1279px（1024×768、768×1024 实测） | 两栏：预览 + `21rem` Inspector | 左栏不占位，顶部工具条出现「组件 N」按钮，点击以左侧抽屉（宽 `min(19.5rem, 88vw)`）打开组件面板；Esc 或点遮罩/关闭按钮收起；`aria-label="组件面板"` |
| <768px（390×844 实测） | 单列预览 | 顶部工具条同时显示「组件 N」与「属性」两个按钮（左侧显示当前选中组件名）；组件面板从左侧抽屉打开，Inspector 从右侧抽屉（宽 `min(23rem, 94vw)`）打开；在组件抽屉里选中组件会自动切换为属性抽屉；抽屉内添加组件后自动打开属性抽屉；底部状态栏隐藏（原有移动端导航保留），校验状态通过预览卡下方的「此物品的校验提示」呈现；无横向滚动 |
| 抽屉细节 | 原生 `<dialog open data-drawer>` 非模态浮层，`z-40`，遮罩 `bg-black/60` | 全局 Esc 处理只检查非抽屉的 `dialog[open]`（如选择器、确认框），因此选择器打开时 Esc 只关闭选择器，不会同时收起抽屉；抽屉打开且无其它对话框时 Esc 关闭抽屉（已在 1024 与 390 宽度实测） |

---

## 8. 未完成项与说明

1. **组件级依赖/冲突的「提示文案」范围**：当前左栏/Inspector 只展示 P0 校验器已经产出的问题（如堆叠 >1 + 耐久 → 警告）；组件选择器内未额外标注「与当前物品可能冲突」的前置提示（例如已选耐久时在选择器里提示「与堆叠 >1 冲突」）。该能力需要在校验器或目录中补充组合元数据，本阶段未扩展规则，避免与 P0 规则重复。
2. **标识符重命名的外部引用**：只改写物品文件、语言键和配方（shaped / shapeless / furnace）引用；战利品表、脚本、其它 JSON 中的引用不会改写（面板内已说明），由校验提示提醒用户。重命名目前不修改贴图文件名 / `item_texture.json` 的 texture key（保持 `p1test_p1_berry`），不影响游戏内显示，因此未纳入本次改动。
3. **预览为 2D 像素风格**：按需求未做 3D 模型预览；物品卡使用真实贴图（如有）或按组件类型选择的模板像素图（`TemplateArt`），tooltip 为 Minecraft 风格近似（非像素字体）。
4. **JSON 视图的 Monaco 依赖 CDN**：桌面宽度下切到 JSON 视图仍使用原有 Monaco（首次加载约 10s，P1 审计已记录）；本阶段未改动代码视图，测试在 390px 下使用原有 `<textarea>` 降级路径完成双向同步验证。
5. **历史面板与 AI 预览**：沿用原有组件，未在本阶段回归测试其内部细节（`SnapshotDiff`、`HistoryPanel`）；撤销/重做与自动保存已在 Playwright 中覆盖。
6. **全仓 `pnpm lint`**：仍因历史文件 CRLF 与既有风格问题失败（183 项，非本阶段引入）；新增/修改的 17 个文件 lint 为 0 错误。
7. **本阶段未开始**：贴图编辑器改造、配方编辑器改造（按要求未自动开始下一阶段）。
