# 第二阶段 · 资源一致性与校验验收

基线 `5ac6132`（上游 `ac57012` + 第一阶段数据保护）。沿用新版工作台、引用面板、主题和工程备份，不需要迁移数据库。

## 修改范围

- `packages/bedrock/src/references.ts`：沿用项目引用图，记录物品、配方、语言、图标及 PNG 之间的关系和检查范围。图集支持字符串、路径对象与数组；校验、预览和清理共用路径解析。删除仍有独立的保守限制，未发现引用不等于允许清理。
- `resourceChanges.ts`、`referenceEdits.ts`：单物品重命名、批量命名空间修改、项目迁移及替换引用共享结构化定位。按 JSON 指针找到原始字符串位置，核对旧值，再只替换该字段。普通备注、脚本、函数和未知类型不做全局替换。标准物品翻译键支持 BP/RP 下多语言文件，保留共享键及原有行尾。
- `builders/item.ts`、`builders/itemWorkshop.ts`：普通模板、个人模板、复制、套装生成共用创建冲突检查。写入前检查物品、语言键、贴图键及 PNG；批量编辑、复制、套装及迁移出现中途错误时不发布部分修改。
- `apps/web/src/components/ItemChangePanel.tsx`、`ResourcePreview.tsx`：在副本上计算影响范围，展示文件增删与逐行差异、新增错误、需人工检查的文件。重命名、删除、迁移、批量编辑、套装、复制、个人模板创建和引用面板替换均需确认。提交前核对快照、保存历史版本；新增校验错误或历史写入失败时阻止应用。整组操作可撤销。普通单件模板创建仍是直接创建，使用同一引擎冲突保护。
- `packages/bedrock/src/validation/`：复用旧分支的组件/配方规则与测试，适配新版组件目录，新增修复材料、弹药、挖掘目标、方块、实体、交互按钮等字段和嵌套数组检查。错误阻止游戏导出，警告要求确认，信息提示不阻止。工程备份仍独立于游戏校验。
- `pack.ts`：不能按 UTF-8 读取的文本按二进制保留，脚本和普通文本保留 BOM；增加工程导入、编辑、导出、再次导入测试。

## 手动验收

在根目录运行 `pnpm install --frozen-lockfile`、`pnpm --filter @mc-studio/bedrock build`、`pnpm dev:web`。用 localhost 打开并刷新到新版。使用下列专门制作的样包，不要在正式项目上做破坏性测试。每个样包通过「导入包」新建项目。

### 1. 重命名和删除

导入 [linked-items.mcaddon](phase2/linked-items.mcaddon)。包含 `audit:apple`、`audit:pear`，配方以梨和木棍合成苹果。

1. 打开苹果 → 物品操作（…）→ 修改物品标识符。ID 输入 `pear` 应拒绝；改为 `red` → 预览变更。核对物品文件、语言键、配方产物变化。先返回取消，原件应不变。
2. 重新预览并确认。原定义变为 `BP/items/red.json`，配方产物为 `audit:red`，配方自身 ID 仍为 `audit:apple`。点击顶部撤销，恢复整个改动。
3. 打开苹果 → 物品操作 → 删除物品。未处理引用前「预览变更」禁用。选择梨作为替换目标，或勾选删除 `BP/recipes/apple.json`。可选同时清理独占的语言、图标和 PNG。预览、确认，再撤销。
4. 在「引用关系」中查看苹果，单独替换引用为梨，确认前检查差异；此操作只换引用，不删除原物品。

### 2. 项目迁移与只读内容

导入 [namespace.mcaddon](phase2/namespace.mcaddon)。项目管理 → 项目设置 → 命名空间改为 `fruit` → 勾选「同步迁移」→ 预览迁移。

- 预览列出 `RP/extra.json` 和 `BP/functions/check.mcfunction` 需人工核对。确认后，在项目文件中查看：备注 `original audit:apple` 与函数注释保持不变；物品、配方 ID、材料、产物及标准语言键更新为 `fruit:`。`RP/texts/fr_FR.lang` 仍有法语翻译。图标键与 PNG 不跟随 ID 改名。
- 在物品库使用「批量修改」改变选中物品命名空间：仅改变选中物品及指向它们的结构化引用，不改配方自身 ID。
- 导出 `.mcaddon` 后再次导入，检查备注、文件和引用。不要用 `.bcstudio` 的恢复流程代替游戏包往返测试。

### 3. 错误组件与备份

导入 [bad-components.mcaddon](phase2/bad-components.mcaddon)。攻击伤害为字符串 `abc`，耐久为 `-1`。预期显示两个错误并阻止导出游戏包，但可备份工程。将伤害改为 `8`，耐久改为 `500` 后应解除阻止。

## 自动化复验

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @mc-studio/web exec playwright install chromium
pnpm --filter @mc-studio/web test:phase1
pnpm --filter @mc-studio/web test:phase2
```

本轮在工作目录完成类型检查、构建、核心引擎 55 项及 Web 4 项单测、第一阶段 7 组及第二阶段 6 组 Chromium 回归。第二阶段浏览器脚本覆盖重名阻断、预览取消、撤销、替换与删除、命名空间迁移、真实下载后解包检查、批量修改、引用面板和错误导出拦截。新增/恢复的 11 个 JS/TS 文件通过 `biome check`。仓库整体 `pnpm lint` 仍未通过，本次环境报告 205 条错误；生产入口超过 Vite 默认 500 kB 预警阈值。

## 边界

- 不是完整 Bedrock 规范验证器。按内置组件目录和三种基础配方做静态检查，不执行脚本、Molang 或加载依赖包。动态引用、外部包和特殊结构仍需人工确认；未覆盖文件会在检查范围或预览中提示。不是所有资源类型都支持可视化编辑或自动迁移。
- 未修改的未知文件以 VFS 内容为准，不能承诺压缩包逐字节相同；导入仍会规范化包路径和 JSON、语言文件的 UTF-8 BOM。直接编辑原始 JSON 可产生错误，此时请备份后修复。
- 浏览器用独立配置与模拟账号接口运行，未联调真实 PostgreSQL 或游戏客户端。API 没有自动测试。未处理第三阶段的启动白屏、Monaco 离线和完整项目管理。
