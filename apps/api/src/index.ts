import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { migrateDb } from "./db/index.js";
import { ensureInitialAdmin } from "./auth.js";

if (
  env.NODE_ENV === "production" &&
  (env.SESSION_SECRET.length < 32 ||
    env.SESSION_SECRET === "dev-only-insecure-session-secret" ||
    env.SESSION_SECRET === "change-me-to-a-long-random-secret")
) {
  throw new Error("请在 .env 设置至少 32 位的随机 SESSION_SECRET。");
}

try {
  await migrateDb();
  await ensureInitialAdmin();
} catch {
  console.error("[mc-studio/api] PostgreSQL 初始化失败，请检查 DATABASE_URL 并重启服务。");
  if (env.NODE_ENV === "production") process.exit(1);
}

const app = createApp();
serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log("[mc-studio/api] listening on http://localhost:" + info.port);
});
