import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  TARGET_BEDROCK_VERSION,
  type VfsSnapshot,
  VirtualFileSystem,
  validateProject,
} from "@mc-studio/bedrock";
import { generateText } from "ai";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { getAiModel } from "./ai/client.js";
import { readAiConfig } from "./ai/config.js";
import { BEDROCK_SYSTEM_PROMPT, createBedrockAiTools } from "./ai/tools.js";
import { env } from "./env.js";
import { cloudRoutes } from "./cloud.js";

const vfsEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), content: z.string() }),
  z.object({ kind: z.literal("binary"), base64: z.string() }),
]);

const vfsSnapshotSchema = z.object({
  version: z.literal(1),
  files: z.record(z.string(), vfsEntrySchema),
});

const aiAssistRequestSchema = z.object({
  prompt: z.string().min(1).max(4000),
  snapshot: vfsSnapshotSchema,
});
export function createApp() {
  const app = new Hono();

  app.route("/api/cloud", cloudRoutes(vfsSnapshotSchema));

  if (env.NODE_ENV === "development") {
    app.use("/api/*", cors());
  }

  app.get("/api/health", (c) => {
    let aiConfigured = false;
    try {
      aiConfigured = Boolean(readAiConfig().apiKey);
    } catch {
      // The assistant reports configuration errors without taking the editor offline.
    }
    return c.json({
      ok: true,
      targetBedrockVersion: TARGET_BEDROCK_VERSION,
      aiConfigured,
    });
  });

  app.post("/api/bedrock/validate", async (c) => {
    const parsed = vfsSnapshotSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Invalid VFS snapshot", details: parsed.error.flatten() }, 400);
    }
    const vfs = VirtualFileSystem.fromSnapshot(parsed.data as VfsSnapshot);
    return c.json(validateProject(vfs));
  });

  app.post("/api/ai/assist", async (c) => {
    const parsed = aiAssistRequestSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Invalid request body", details: parsed.error.flatten() }, 400);
    }

    const vfs = VirtualFileSystem.fromSnapshot(parsed.data.snapshot as VfsSnapshot);
    const tools = createBedrockAiTools(vfs);

    try {
      const result = await generateText({
        model: getAiModel(),
        system: BEDROCK_SYSTEM_PROMPT,
        prompt: parsed.data.prompt,
        tools,
        maxSteps: 6,
      });

      return c.json({
        reply: result.text,
        snapshot: vfs.toSnapshot(),
        validation: validateProject(vfs),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 502);
    }
  });

  if (env.NODE_ENV === "production") {
    const webDistRoot = path.resolve(process.cwd(), "apps/web/dist");
    app.use("/*", serveStatic({ root: webDistRoot }));
    app.get("*", serveStatic({ root: webDistRoot, path: "index.html" }));
  }

  return app;
}
