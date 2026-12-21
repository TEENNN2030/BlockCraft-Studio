import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

// Auto-load monorepo root .env in development if present (Node 22+)
const rootEnvPath = path.resolve(process.cwd(), "../../.env");
const localEnvPath = path.resolve(process.cwd(), ".env");
for (const candidate of [localEnvPath, rootEnvPath]) {
  if (existsSync(candidate) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(candidate);
    break;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  ASSETS_DIR: z.string().min(1).default("./.data/assets"),
  DATABASE_URL: z.string().min(1).default("postgres://mcstudio:mcstudio@localhost:5432/mcstudio"),
  SESSION_SECRET: z
    .string()
    .default("")
    .transform((value) => value || "dev-only-insecure-session-secret"),
  ADMIN_USERNAME: z.string().trim().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  AI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  AI_API_FORMAT: z.enum(["chat", "responses", ""]).optional(),
  AI_API_KEY: z.string().default(""),
  AI_MODEL: z.string().min(1).default("gpt-4o-mini"),
});

export type AppEnv = z.infer<typeof envSchema>;

export const env: AppEnv = envSchema.parse(process.env);
