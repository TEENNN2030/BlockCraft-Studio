import { unzipSync, zipSync } from "fflate";
import { VirtualFileSystem, normalizeVfsPath } from "./vfs.js";

const TEXT_EXTENSIONS = new Set([
  ".json",
  ".lang",
  ".txt",
  ".mcfunction",
  ".js",
  ".ts",
  ".molang",
  ".md",
]);

function isTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  for (const ext of TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

const textDecoder = new TextDecoder("utf-8", { fatal: true });
const preserveText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function exportMcaddon(vfs: VirtualFileSystem): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  for (const path of vfs.listFiles()) {
    const bytes = vfs.readBytes(path);
    if (bytes) {
      archive[path] = bytes;
    }
  }
  return zipSync(archive, { level: 6 });
}

export function importMcaddon(bytes: Uint8Array): VirtualFileSystem {
  const vfs = new VirtualFileSystem();
  const found = new Set<string>();

  function unpack(archive: Uint8Array, nested = false) {
    const files = Object.entries(unzipSync(archive))
      .filter(([path]) => !path.endsWith("/") && !path.startsWith("__MACOSX/"))
      .map(([path, data]) => [normalizeVfsPath(path.replace(/^(\.\/)+/, "")), data] as const);
    const roots: { prefix: string; pack: string }[] = [];
    for (const [path, data] of files) {
      if (!/(^|\/)manifest\.json$/i.test(path)) continue;
      const prefix = path.slice(0, -"manifest.json".length);
      let manifest;
      try {
        manifest = JSON.parse(textDecoder.decode(data)) as { modules?: { type: string }[] };
      } catch {
        throw new Error(`${path} 格式错误，无法识别包类型。`);
      }
      const types = manifest?.modules?.map((m) => m.type) ?? [];
      const pack = types.includes("resources")
        ? "RP"
        : types.some((type) => type === "data" || type === "script")
          ? "BP"
          : null;
      if (!pack) throw new Error(`${path} 不是受支持的行为包或资源包。`);
      if (found.has(pack)) throw new Error(`包含多个 ${pack} 包，请拆分后分别导入。`);
      found.add(pack);
      roots.push({ prefix, pack });
    }
    roots.sort((a, b) => b.prefix.length - a.prefix.length);
    for (const [path, data] of files) {
      const root = roots.find(({ prefix }) => path.startsWith(prefix));
      if (!root && !nested && /\.mcpack$/i.test(path)) {
        unpack(data, true);
        continue;
      }
      const relative = root ? path.slice(root.prefix.length) : path;
      const target = root
        ? `${root.pack}/${relative.replace(/^manifest\.json$/i, "manifest.json")}`
        : path;
      if (vfs.has(target)) throw new Error(`导入文件路径重复：${target}`);
      if (isTextPath(target)) {
        try {
          const decoder = /\.(json|lang)$/i.test(target) ? textDecoder : preserveText;
          vfs.writeText(target, decoder.decode(data));
        } catch {
          // Unknown encodings must not acquire U+FFFD bytes on re-export.
          vfs.writeBinary(target, data);
        }
      } else vfs.writeBinary(target, data);
    }
  }
  unpack(bytes);
  if (!found.size) throw new Error("找不到 manifest.json，请选择基岩版行为包或资源包。");
  return vfs;
}
