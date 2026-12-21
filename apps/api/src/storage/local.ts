import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env.js";

export interface AssetStorage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

function resolveSafePath(rootDir: string, key: string): string {
  const normalizedKey = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalizedKey || normalizedKey.includes("..")) {
    throw new Error(`Unsafe storage key: "${key}"`);
  }
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, normalizedKey);
  if (!absTarget.startsWith(`${absRoot}${path.sep}`)) {
    throw new Error(`Storage key escapes root directory: "${key}"`);
  }
  return absTarget;
}

export class LocalDiskStorage implements AssetStorage {
  constructor(private readonly rootDir: string = env.ASSETS_DIR) {}

  async put(key: string, data: Uint8Array): Promise<void> {
    const filePath = resolveSafePath(this.rootDir, key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, data);
  }

  async get(key: string): Promise<Uint8Array | null> {
    const filePath = resolveSafePath(this.rootDir, key);
    try {
      const buf = await readFile(filePath);
      return new Uint8Array(buf);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const filePath = resolveSafePath(this.rootDir, key);
    await rm(filePath, { force: true });
  }
}

export const assetStorage: AssetStorage = new LocalDiskStorage();
