import {
  NAMESPACE_REGEX,
  type ProjectSettings,
  VirtualFileSystem,
  readProjectSettings,
  updateProjectSettings,
} from "@mc-studio/bedrock";
import { ArrowLeft, Check, FolderPlus, History, Package, Settings2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { EditorDraft } from "../store/backup.js";
import { guardDraft, useEditorDraft } from "../store/editorDraft.js";
import { type RecentProject, listRecentProjects } from "../store/projectDatabase.js";
import { useProjectStore } from "../store/projectStore.js";
import { BackupButton } from "./BackupButton.js";
import {
  Dependencies,
  type DependencyDraft,
  parseDependencies,
  readDraft,
} from "./Dependencies.js";
import { Panel } from "./Panel.js";
import { PngInput } from "./PngInput.js";
import { type ChangePlan, ResourcePreview } from "./ResourcePreview.js";

type Mode = "projects" | "new" | "settings";
interface Props {
  initial: Mode;
  recovered?: Extract<EditorDraft, { kind: "project" }>;
  onClose: () => void;
  onOpen: (resume: boolean) => void;
  onHistory: () => void;
}

export function ProjectPanel({ initial, recovered, onClose, onOpen, onHistory }: Props) {
  const {
    recent,
    projectId,
    projectName,
    namespace,
    snapshot,
    openProject,
    initProject,
    updateSettings,
    user,
    uploadLocal,
    historyError,
  } = useProjectStore();
  const [plan, setPlan] = useState<ChangePlan>();
  const [mode, setMode] = useState<Mode>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(!!recovered);
  const [migrate, setMigrate] = useState(recovered?.migrate ?? false);
  const [name, setName] = useState(recovered?.name ?? "");
  const [ns, setNs] = useState(recovered?.ns ?? "");
  const [description, setDescription] = useState(recovered?.description ?? "");
  const [version, setVersion] = useState(recovered?.version ?? "1.0.0");
  const [dependencies, setDependencies] = useState<DependencyDraft | undefined>(
    recovered?.dependencies,
  );
  const [icon, setIcon] = useState<string | null | undefined>(recovered?.icon);
  const draft = useMemo<EditorDraft | undefined>(() => {
    if (dirty && mode !== "projects")
      return { kind: "project", mode, name, ns, description, version, icon, dependencies, migrate };
  }, [dirty, mode, name, ns, description, version, icon, dependencies, migrate]);
  useEditorDraft(draft, () => setDirty(false));
  const [local, setLocal] = useState<RecentProject[] | null>(null);
  const existing = snapshot.files["RP/pack_icon.png"] ?? snapshot.files["BP/pack_icon.png"];
  const preview =
    icon === undefined && mode === "settings" && existing?.kind === "binary"
      ? existing.base64
      : icon;
  function changeMode(next: Mode) {
    setError("");
    try {
      const vfs = next === "settings" ? VirtualFileSystem.fromSnapshot(snapshot) : null;
      const settings = vfs ? readProjectSettings(vfs) : null;
      setDependencies(vfs ? readDraft(vfs) : undefined);
      setName(settings?.name ?? "");
      setNs(settings ? namespace : "");
      setDescription(settings?.description ?? "");
      setVersion(settings?.version.join(".") ?? "1.0.0");
      setIcon(undefined);
      setMigrate(false);
      setMode(next);
    } catch {
      setError("请先在项目文件中修复 manifest.json，再修改项目设置。");
    }
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const edit = mode === "settings";
  const title = mode === "projects" ? "项目管理" : edit ? "项目设置" : "新建项目";
  return (
    <Panel
      title={title}
      onClose={() => {
        if (!busy) guardDraft(onClose);
      }}
    >
      {mode === "projects" ? (
        <div className="space-y-5 p-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              className="action primary"
              onClick={() => changeMode("new")}
            >
              <FolderPlus size={16} />
              新建项目
            </button>
            <button
              type="button"
              className="action border border-ink/12"
              disabled={busy}
              onClick={() => changeMode("settings")}
            >
              <Settings2 size={16} />
              项目设置
            </button>
            <button
              type="button"
              className="action col-span-2 border border-ink/12"
              disabled={busy}
              onClick={onHistory}
            >
              <History size={16} />
              历史版本
              {historyError && <span className="text-xs text-amber-300">记录失败</span>}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
            <span>含草稿的 .bcstudio 文件，可用「导入包」恢复为副本。</span>
            <BackupButton />
          </div>
          <section>
            <h3 className="font-semibold">{user ? "个人云端" : "最近项目"}</h3>
            <p className="mt-1 mb-3 text-xs leading-relaxed text-zinc-400">
              {user
                ? "新建、导入和编辑的项目会自动保存到当前账号。"
                : "项目自动保存在此浏览器中。清除网站数据会移除本地项目，请定期导出备份。"}
            </p>
            {user && (
              <div className="mb-4">
                <button
                  type="button"
                  className="action w-full border border-ink/12 text-emerald-300"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => setLocal(local ? null : await listRecentProjects()))
                  }
                >
                  {local ? "收起本机项目" : "选择本机项目上传"}
                </button>
                {local && (
                  <div className="mt-2 space-y-2 rounded-xl bg-zinc-950/60 p-3">
                    <p className="text-xs leading-relaxed text-zinc-400">
                      {local.length
                        ? "上传后会打开新的云端副本，本机原件保持不变。"
                        : "此浏览器中没有本机项目。"}
                    </p>
                    {local.map((item) => (
                      <div key={item.id} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate font-medium">{item.projectName}</strong>
                          <span className="block truncate text-xs text-zinc-400">
                            {item.namespace} · {new Date(item.updatedAt).toLocaleString("zh-CN")}
                          </span>
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          className="action text-emerald-300"
                          onClick={() =>
                            void run(async () => {
                              await uploadLocal(item.id);
                              onOpen(false);
                            })
                          }
                        >
                          上传
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {recent.map((item) => (
              <button
                type="button"
                key={item.id}
                disabled={busy}
                aria-current={item.id === projectId}
                className="mb-2 flex w-full items-center gap-3 rounded-xl border border-ink/8 bg-zinc-950/40 p-3 text-left hover:border-ink/20 aria-current:border-emerald-500/50"
                onClick={() =>
                  void run(async () => {
                    if (item.id !== projectId) await openProject(item.id);
                    onOpen(true);
                  })
                }
              >
                <Package size={18} className="shrink-0 text-emerald-300" />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate font-medium">
                    {item.id === projectId ? projectName : item.projectName}
                  </strong>
                  <span className="block truncate text-xs text-zinc-400">
                    {item.namespace} · {new Date(item.updatedAt).toLocaleString("zh-CN")}
                  </span>
                </span>
                {item.id === projectId && (
                  <Check aria-label="当前项目" size={16} className="text-emerald-300" />
                )}
              </button>
            ))}
          </section>
        </div>
      ) : (
        <form
          className="space-y-4 p-4"
          onChangeCapture={() => setDirty(true)}
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              if (!name.trim()) throw new Error("请输入项目名称。");
              if (!NAMESPACE_REGEX.test(ns) || ns === "minecraft")
                throw new Error(
                  "请使用 2–32 位小写字母、数字和下划线，以字母开头，不能使用 minecraft。",
                );
              const parts = version.split(".").map(Number);
              if (!/^\d+\.\d+\.\d+$/.test(version) || parts.some((n) => n > 65535))
                throw new Error("版本格式如 1.0.0，每段应介于 0 和 65535 之间。");
              const settings: ProjectSettings = {
                name: name.trim(),
                namespace: ns,
                description,
                version: parts as ProjectSettings["version"],
                icon,
              };
              if (edit) {
                if (dependencies) settings.dependencies = parseDependencies(dependencies);
                if (migrate && ns !== namespace) {
                  const draft = VirtualFileSystem.fromSnapshot(snapshot);
                  const impact = updateProjectSettings(
                    draft,
                    { ...readProjectSettings(draft), namespace },
                    settings,
                    true,
                  );
                  setPlan({
                    base: snapshot,
                    result: draft.toSnapshot(),
                    impact,
                    namespace: ns,
                    projectName: settings.name,
                    title: `迁移命名空间 · ${namespace} → ${ns}`,
                  });
                  return;
                }
                updateSettings(settings, false);
                onClose();
              } else {
                await initProject(settings);
                onOpen(false);
              }
            });
          }}
        >
          {dirty && <BackupButton />}
          <button
            className="action px-0"
            type="button"
            disabled={busy}
            onClick={() => guardDraft(() => (recovered ? onClose() : changeMode("projects")))}
          >
            <ArrowLeft size={16} />
            最近项目
          </button>
          <div className="flex items-center gap-4">
            <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-zinc-800">
              {preview ? (
                <img
                  className="size-full object-contain [image-rendering:pixelated]"
                  src={`data:image/png;base64,${preview}`}
                  alt="包图标"
                />
              ) : (
                <Package size={28} className="text-zinc-500" />
              )}
            </div>
            <div className="flex-1">
              <PngInput
                label={preview ? "更换包图标" : "上传包图标"}
                onLoad={(data) => setIcon(data)}
              />
              {preview && (
                <button
                  type="button"
                  className="action danger"
                  onClick={() => {
                    setDirty(true);
                    setIcon(null);
                  }}
                >
                  移除图标
                </button>
              )}
            </div>
          </div>
          <label className="grid gap-1.5">
            项目名称
            <input
              required
              className="control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如，红宝石装备"
            />
          </label>
          <label className="grid gap-1.5">
            命名空间
            <input
              required
              autoCapitalize="off"
              className="control font-mono"
              value={ns}
              onChange={(e) => setNs(e.target.value)}
              placeholder="ruby_gear"
            />
          </label>
          {edit && ns !== namespace && (
            <label className="flex items-start gap-2 rounded-lg bg-amber-400/10 p-3 text-xs leading-relaxed text-amber-200">
              <input
                type="checkbox"
                className="mt-1 shrink-0 accent-emerald-500"
                checked={migrate}
                onChange={(e) => setMigrate(e.target.checked)}
              />
              同步迁移 {namespace}: 下的物品、支持的配方
              ID、结构化物品引用和标准语言键。脚本、函数和其他文本保留原文，需手动核对。
            </label>
          )}
          <label className="grid gap-1.5">
            包版本号
            <input
              className="control font-mono"
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </label>
          <label className="grid gap-1.5">
            项目描述
            <input
              className="control"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="选填"
            />
          </label>
          {edit && dependencies && (
            <Dependencies
              draft={dependencies}
              version={version}
              onChange={(value) => {
                setDirty(true);
                setDependencies(value);
              }}
            />
          )}
          <button type="submit" disabled={busy} className="action primary w-full">
            {edit ? (migrate && ns !== namespace ? "预览迁移" : "保存设置") : "创建项目"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="px-4 pb-4 text-red-300">
          {error}
        </p>
      )}
      {plan && <ResourcePreview plan={plan} cancel={() => setPlan(undefined)} done={onClose} />}
    </Panel>
  );
}
