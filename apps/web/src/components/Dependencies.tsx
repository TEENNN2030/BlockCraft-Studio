import type {
  BedrockManifest,
  ManifestDependency,
  ProjectSettings,
  VirtualFileSystem,
} from "@mc-studio/bedrock";
import { Link2, Plus, Trash2 } from "lucide-react";

const packs = ["BP", "RP"] as const;
type Pack = (typeof packs)[number];
interface Row {
  module: boolean;
  id: string;
  version: string;
  original?: ManifestDependency;
}
export type DependencyDraft = Record<
  Pack,
  {
    uuid: string;
    version: string;
    rows: Row[];
    changed: boolean;
  }
>;

export function readDraft(vfs: VirtualFileSystem): DependencyDraft {
  function read(pack: Pack) {
    const manifest = vfs.readJson<BedrockManifest>(pack + "/manifest.json");
    if (!manifest) throw new Error("缺少包清单。");
    return {
      uuid: manifest.header.uuid,
      version: manifest.header.version.join("."),
      changed: false,
      rows: (manifest.dependencies ?? []).map((dep) => ({
        module: !!dep.module_name,
        id: dep.module_name ?? dep.uuid ?? "",
        version: Array.isArray(dep.version) ? dep.version.join(".") : String(dep.version ?? ""),
        original: dep,
      })),
    };
  }
  return { BP: read("BP"), RP: read("RP") };
}

export function parseDependencies(draft: DependencyDraft) {
  const changes: NonNullable<ProjectSettings["dependencies"]> = {};
  for (const pack of packs) {
    if (!draft[pack].changed) continue;
    const seen = new Set<string>();
    changes[pack] = draft[pack].rows.map((row): ManifestDependency => {
      const id = row.id.trim();
      const version = row.version.trim();
      const key = id.toLowerCase();
      if (seen.has(key)) throw new Error(`${pack} 中的依赖「${id}」重复。`);
      seen.add(key);
      if (row.module) {
        if (!/^(@[\w.-]+\/)?[\w.-]+$/.test(id) || !/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version))
          throw new Error("请填写模块名称和版本，例如 @minecraft/server 和 2.0.0。");
        const original = row.original?.module_name ? row.original : undefined;
        return { ...original, module_name: id, version };
      }
      if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))
        throw new Error(`请为 ${pack} 填写有效的依赖包 UUID。`);
      if (key === draft[pack].uuid.toLowerCase()) throw new Error("包不能依赖自身。");
      const parts = version.split(".").map(Number);
      if (!/^\d+\.\d+\.\d+$/.test(version) || parts.some((part) => part > 65535))
        throw new Error("依赖包版本格式如 1.0.0，每段不超过 65535。");
      const original = row.original?.uuid ? row.original : undefined;
      return { ...original, uuid: id, version: parts as ProjectSettings["version"] };
    });
  }
  return changes;
}

export function Dependencies({
  draft,
  version,
  onChange,
}: { draft: DependencyDraft; version: string; onChange: (draft: DependencyDraft) => void }) {
  return (
    <section className="space-y-4 border-t border-zinc-800 pt-4">
      <h3 className="font-semibold">依赖管理</h3>
      {packs.map((pack) => {
        const { rows } = draft[pack];
        const other = draft[pack === "BP" ? "RP" : "BP"];
        function change(next: Row[]) {
          onChange({ ...draft, [pack]: { ...draft[pack], rows: next, changed: true } });
        }
        function update(index: number, patch: Partial<Row>) {
          change(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
        }
        return (
          <div key={pack} className="space-y-2">
            <h4 className="text-xs font-medium text-zinc-400">
              {pack === "BP" ? "行为包 BP" : "资源包 RP"} · {rows.length} 项
            </h4>
            {rows.map((row, index) => {
              const linked = !row.module && row.id === other.uuid;
              return (
                <div
                  key={index}
                  className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm">
                      {linked && <Link2 size={15} className="text-emerald-300" />}
                      {linked
                        ? pack === "BP"
                          ? "本项目资源包"
                          : "本项目行为包"
                        : row.module
                          ? "脚本模块"
                          : "外部包"}
                    </span>
                    <button
                      type="button"
                      className="action danger min-h-8 px-2"
                      aria-label={`移除依赖 ${row.id}`}
                      onClick={() => change(rows.filter((_, i) => i !== index))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {linked ? (
                    <code className="block break-all text-xs text-zinc-400">{row.id}</code>
                  ) : (
                    <input
                      className="control w-full font-mono text-xs"
                      aria-label={row.module ? "模块名称" : "依赖包 UUID"}
                      placeholder={row.module ? "@minecraft/server" : "依赖包 UUID"}
                      required
                      value={row.id}
                      onChange={(event) => update(index, { id: event.target.value })}
                    />
                  )}
                  {linked && version !== draft.BP.version ? (
                    <p className="text-xs text-emerald-300">版本将同步为 {version}</p>
                  ) : linked && row.version === other.version ? (
                    <p className="text-xs text-zinc-400">版本 {other.version} · 随包版本自动更新</p>
                  ) : linked ? (
                    <button
                      type="button"
                      className="action text-xs text-amber-300"
                      onClick={() => update(index, { version: other.version })}
                    >
                      {row.version} → 同步为 {other.version}
                    </button>
                  ) : (
                    <label className="flex items-center gap-2 text-xs text-zinc-400">
                      版本
                      <input
                        required
                        className="control flex-1 font-mono text-zinc-200"
                        value={row.version}
                        onChange={(event) => update(index, { version: event.target.value })}
                      />
                    </label>
                  )}
                </div>
              );
            })}
            {pack === "BP" && !rows.some((row) => row.id === other.uuid) && (
              <button
                type="button"
                className="action w-full border border-emerald-400/30 text-emerald-300"
                onClick={() =>
                  change([...rows, { module: false, id: other.uuid, version: other.version }])
                }
              >
                <Link2 size={15} />
                关联本项目资源包
              </button>
            )}
            <div className="flex gap-1">
              <button
                type="button"
                className="action px-2 text-xs"
                onClick={() => change([...rows, { module: false, id: "", version: "1.0.0" }])}
              >
                <Plus size={14} />
                添加包依赖
              </button>
              {pack === "BP" && (
                <button
                  type="button"
                  className="action px-2 text-xs"
                  onClick={() => change([...rows, { module: true, id: "", version: "2.0.0" }])}
                >
                  <Plus size={14} />
                  添加脚本模块
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
