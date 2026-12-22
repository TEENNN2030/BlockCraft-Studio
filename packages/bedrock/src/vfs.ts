import type { VfsEntry, VfsSnapshot } from "./types.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

export function normalizeVfsPath(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+/g, "/");
  if (!unified || unified.endsWith("/")) {
    throw new Error(`Invalid VFS file path: "${rawPath}"`);
  }
  const segments = unified.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") {
      throw new Error(`Unsafe VFS path segment in "${rawPath}"`);
    }
  }
  return segments.join("/");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class VirtualFileSystem {
  private readonly files = new Map<string, VfsEntry>();

  constructor(initial?: Record<string, VfsEntry>) {
    if (initial) {
      for (const [path, entry] of Object.entries(initial)) {
        this.files.set(normalizeVfsPath(path), { ...entry });
      }
    }
  }

  static fromSnapshot(snapshot: VfsSnapshot): VirtualFileSystem {
    return new VirtualFileSystem(snapshot.files);
  }

  toSnapshot(): VfsSnapshot {
    const out: Record<string, VfsEntry> = {};
    for (const path of this.listFiles()) {
      const entry = this.files.get(path);
      if (entry) {
        out[path] = { ...entry };
      }
    }
    return { version: 1, files: out };
  }

  clone(): VirtualFileSystem {
    return VirtualFileSystem.fromSnapshot(this.toSnapshot());
  }

  /** Publish a staged operation only after all reads, checks and writes succeed. */
  transaction<T>(work: (draft: VirtualFileSystem) => T): T {
    const draft = this.clone();
    const result = work(draft);
    this.files.clear();
    for (const [path, entry] of draft.files) this.files.set(path, entry);
    return result;
  }

  has(path: string): boolean {
    return this.files.has(normalizeVfsPath(path));
  }

  getEntry(path: string): VfsEntry | undefined {
    return this.files.get(normalizeVfsPath(path));
  }

  readText(path: string): string | undefined {
    const entry = this.getEntry(path);
    if (!entry) return undefined;
    if (entry.kind === "text") return entry.content;
    return textDecoder.decode(base64ToBytes(entry.base64));
  }

  readBytes(path: string): Uint8Array | undefined {
    const entry = this.getEntry(path);
    if (!entry) return undefined;
    if (entry.kind === "binary") return base64ToBytes(entry.base64);
    return textEncoder.encode(entry.content);
  }

  readJson<T = unknown>(path: string): T | undefined {
    const text = this.readText(path);
    if (text === undefined) return undefined;
    return JSON.parse(text) as T;
  }

  writeText(path: string, content: string): void {
    this.files.set(normalizeVfsPath(path), { kind: "text", content });
  }

  writeJson(path: string, data: unknown): void {
    this.writeText(path, `${JSON.stringify(data, null, 2)}\n`);
  }

  writeBinary(path: string, bytes: Uint8Array): void {
    this.files.set(normalizeVfsPath(path), { kind: "binary", base64: bytesToBase64(bytes) });
  }

  writeBase64(path: string, base64: string): void {
    this.files.set(normalizeVfsPath(path), { kind: "binary", base64 });
  }

  delete(path: string): boolean {
    return this.files.delete(normalizeVfsPath(path));
  }

  listFiles(prefix?: string): string[] {
    const normalizedPrefix = prefix ? `${prefix.replace(/\\/g, "/").replace(/^\/+/, "")}` : "";
    const keys = Array.from(this.files.keys()).sort();
    if (!normalizedPrefix) return keys;
    return keys.filter((k) => k.startsWith(normalizedPrefix));
  }
}
