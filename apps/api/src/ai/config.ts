import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { env } from "../env.js";

const file = new URL("../../../../ai.config.json", import.meta.url);
const aiConfigSchema = z.object({
  baseURL: z.string().trim().url(),
  format: z.enum(["responses", "chat"]),
  model: z.string().trim().min(1),
  apiKey: z.string().trim(),
});

export function readAiConfig() {
  if (!existsSync(file)) {
    return {
      baseURL: env.AI_BASE_URL,
      format: env.AI_API_FORMAT || (/\/responses\/?$/.test(env.AI_BASE_URL) ? "responses" : "chat"),
      model: env.AI_MODEL,
      apiKey: env.AI_API_KEY,
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("无法读取 ai.config.json，请检查文件权限和 JSON 格式。");
  }
  const result = aiConfigSchema.safeParse(data);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error(`ai.config.json 配置有误，请检查 ${fields.join("、") || "文件内容"}。`);
  }
  return result.data;
}
