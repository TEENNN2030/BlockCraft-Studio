# MC Addon Studio

Minecraft 基岩版行为包（BP）/ 资源包（RP）在线可视化编辑器与 AI 辅助开发平台（Monorepo）。

## 目录结构

- `packages/bedrock` — 基岩版核心引擎（VFS、Manifest 生成、物品构建器、AJV + 跨文件引用校验、`.mcaddon` 导入导出）
- `apps/api` — Hono 后端服务、PostgreSQL (Drizzle ORM)、本地磁盘素材存储、OpenAI 兼容 AI 中转网关
- `apps/web` — Vite + React + TypeScript + Tailwind + Zustand + Monaco Editor 前端工作台

## 本地开发

使用 Node.js 22+ 和 pnpm。首次配置时复制 `.env.example` 为 `.env`，保留已有配置。填入以下三项。

| 变量 | 用途 |
| --- | --- |
| `ADMIN_USERNAME` | 初始管理员用户名，1–64 位 |
| `ADMIN_PASSWORD` | 初始密码，8–256 位，建议使用随机密码 |
| `SESSION_SECRET` | 会话签名密钥，生产环境至少 32 位。可运行 `node -p "require('node:crypto').randomBytes(32).toString('hex')"` 生成 |

```bash
pnpm install
pnpm --filter @mc-studio/bedrock build
docker compose up -d postgres
pnpm dev
```

使用已有 PostgreSQL 时跳过 Docker 命令，在 `.env` 设置 `DATABASE_URL`，指向为本网站创建的数据库。后端启动时自动执行 Drizzle 迁移。默认前端为 `http://localhost:5173`，后端为 `http://localhost:3001`。仅使用游客本机编辑可运行 `pnpm dev:web`。

## 账号与云端保存

- 数据库中没有管理员时，服务启动会按上述配置创建首个管理员。成功后可清空 `ADMIN_PASSWORD`。修改环境变量不会重置已有账号的密码。
- 在网站顶部点“登录”。管理员点击用户名，在“账号与云端”分配普通账号或停用、启用账号。没有公开注册入口。停用会撤销该账号的会话，项目保留。
- 游客项目保存在当前浏览器。登录后加载个人云端项目，新建、导入和编辑自动保存。需要迁移时，打开“项目管理 → 选择本机项目上传”，逐个上传副本。共用浏览器时，本机项目对同一浏览器配置文件的使用者可见。
- 项目保存请求上限为 64 MiB（含 Base64 编码）。同时编辑同一项目发生冲突时，可另存云端副本。离开前请确认顶部显示“已保存到云端”。
- 备份或迁移时请同时保留 PostgreSQL 和 `ASSETS_DIR` 下的素材。默认开发目录为 `apps/api/.data/assets`。

## AI 助手配置

编辑项目根目录的 `ai.config.json`。如果文件不存在，复制 `ai.config.example.json` 并重命名为 `ai.config.json`。请将密钥填入实际配置文件，模板中保留空值。

```json
{
  "baseURL": "https://api.openai.com/v1",
  "format": "responses",
  "model": "gpt-4o-mini",
  "apiKey": ""
}
```

`format` 可填 `responses` 或 `chat`，分别使用 `/responses` 或 `/chat/completions`。中转服务和模型需要支持所选接口及函数调用。服务端在每次请求时读取配置。仅在文件不存在时，本地后端才使用旧的 `AI_*` 环境变量。

## 生产部署（自建服务器）

```bash
cp .env.example .env
# 设置 .env 中的 SESSION_SECRET、ADMIN_USERNAME、ADMIN_PASSWORD，并准备好根目录的 ai.config.json
test -f ai.config.json || cp ai.config.example.json ai.config.json
docker compose up -d --build
```

生产环境通过 HTTPS 访问，以便浏览器接受安全会话 Cookie。Docker 使用 `pg_data` 和 `assets_data` 两个持久卷。首次部署前在 `.env` 设置独立的 `POSTGRES_PASSWORD`，不要使用示例密码。
