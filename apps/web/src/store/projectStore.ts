import {
  type CreateItemFromTemplateInput,
  type ItemDefinitionInput,
  type ItemMenuCategory,
  type ProjectReferences,
  type ProjectSettings,
  type Recipe,
  type TextureCleanupResult,
  type TextureDeletionResult,
  type ValidationResult,
  type VfsSnapshot,
  VirtualFileSystem,
  addItemToVfs,
  analyzeProject,
  bindItemTexture,
  cleanupUnusedTextures,
  createEmptyAddonProject,
  createItemFromTemplate,
  deleteTextureAsset,
  exportMcaddon,
  isRecipeFilePath,
  readProjectSettings,
  removeItemComponent,
  setItemComponent,
  setProjectIcon,
  updateItemMeta,
  updateProjectSettings,
  writeRecipe,
  writeTexture,
} from "@mc-studio/bedrock";
import { create } from "zustand";
import { makeBackup } from "./backup.js";
import {
  CloudError,
  type CloudUser,
  currentUser,
  listCloudProjects,
  readCloudProject,
  saveCloudProject,
} from "./cloudApi.js";
import { useDraftStore } from "./editorDraft.js";
import { saveVersion } from "./history.js";
import { checkpoint } from "./recovery.js";

import {
  LocalConflict,
  type ProjectData,
  type RecentProject,
  listRecentProjects,
  readProject,
  saveProject,
} from "./projectDatabase.js";

interface ProjectState extends ProjectData {
  projectId: string;
  recent: RecentProject[];
  saveStatus: "pending" | "saved" | "error";
  user: CloudUser | null;
  revision: string | null;
  saveError: string;
  conflict: boolean;
  outdated: boolean;
  loadGeneration: number;
  reloadLocal: () => Promise<void>;
  importBackup: (project: ProjectData) => Promise<void>;
  past: ProjectData[];
  future: ProjectData[];
  undo: () => void;
  redo: () => void;
  openProject: (id: string) => Promise<void>;
  uploadLocal: (id: string) => Promise<void>;
  updateSettings: (settings: ProjectSettings, migrate: boolean) => void;
  changeTexture: (input: {
    itemPath?: string;
    path: string;
    png?: string;
    replace?: boolean;
  }) => void;
  deleteTexture: (assetId: string) => Promise<TextureDeletionResult>;
  cleanupTextures: () => Promise<TextureCleanupResult>;
  validation: ValidationResult;
  references: ProjectReferences;
  initProject: (settings: ProjectSettings, imported?: VirtualFileSystem) => Promise<void>;
  focusRange?: { start: number; end: number };
  selectFile: (path: string, focusRange?: ProjectState["focusRange"]) => void;
  updateTextFile: (path: string, content: string) => void;
  addItem: (input: Omit<ItemDefinitionInput, "namespace">) => void;
  addItemFromTemplate: (input: Omit<CreateItemFromTemplateInput, "namespace">) => string;
  applyResourceChange: (plan: {
    base: VfsSnapshot;
    result: VfsSnapshot;
    selectedPath?: string | null;
    projectName?: string;
    namespace?: string;
  }) => Promise<void>;
  saveRecipe: (recipe: Recipe, path?: string, keepSelection?: boolean) => void;
  removeRecipe: (path: string) => void;
  setItemComponentValue: (path: string, componentId: string, value: unknown) => void;
  deleteItemComponent: (path: string, componentId: string) => void;
  patchItemMeta: (
    path: string,
    patch: { menuCategory?: ItemMenuCategory; displayNameZh?: string; displayNameEn?: string },
  ) => void;
  applySnapshot: (snapshot: VfsSnapshot) => void;
  restoreVersion: (project: ProjectData) => void;
  historyError: boolean;

  exportArchive: () => Uint8Array;
}

function createInitialState() {
  const vfs = createEmptyAddonProject({
    name: "团队示例包",
    description: "由 MC Addon Studio 创建",
    namespace: "myteam",
  });
  const demo = addItemToVfs(vfs, {
    namespace: "myteam",
    id: "ruby_sword",
    displayNameZh: "红宝石剑",
    displayNameEn: "Ruby Sword",
    category: "equipment",
    maxStackSize: 1,
    damage: 10,
    durability: 1200,
    handEquipped: true,
  });
  return {
    projectName: "团队示例包",
    namespace: "myteam",
    snapshot: vfs.toSnapshot(),
    selectedPath: demo.itemPath,
    ...analyzeProject(vfs, "myteam"),
  };
}

function capture({ projectName, namespace, selectedPath, snapshot }: ProjectData): ProjectData {
  return { projectName, namespace, selectedPath, snapshot };
}

function restore(project: ProjectData) {
  return {
    ...project,
    ...analyzeProject(VirtualFileSystem.fromSnapshot(project.snapshot), project.namespace),
  };
}

const recordedBeforeDeletion = new WeakSet<VfsSnapshot>();

export const useProjectStore = create<ProjectState>((set, get) => {
  let lastEdit = { key: "", time: 0 };

  function commit(
    vfs: VirtualFileSystem,
    changes: Partial<Omit<ProjectData, "snapshot">> = {},
    key = "",
  ) {
    const state = get();
    const now = Date.now();
    const merge = key && key === lastEdit.key && now - lastEdit.time < 650;
    lastEdit = { key, time: now };
    set({
      ...changes,
      snapshot: vfs.toSnapshot(),
      ...analyzeProject(vfs, changes.namespace ?? state.namespace),
      past: merge ? state.past : [...state.past.slice(-49), capture(state)],
      future: [],
    });
  }

  function switchProject(projectId: string, project: ProjectData, revision?: string | null) {
    lastEdit.key = "";
    set({
      ...restore(capture(project)),
      focusRange: undefined,
      projectId,
      revision: revision ?? null,
      loadGeneration: get().loadGeneration + 1,
      outdated: false,
      past: [],
      future: [],
      saveStatus: revision !== undefined ? "saved" : "pending",
      saveError: "",
      conflict: false,
    });
  }

  async function commitWithHistory(
    vfs: VirtualFileSystem,
    changes: Partial<Omit<ProjectData, "snapshot">> = {},
    deletion = true,
  ) {
    const before = get();
    try {
      await saveVersion(before, capture(before));
    } catch {
      throw new Error(
        deletion
          ? "无法写入删除前的历史版本，已取消操作。请检查本机存储空间。"
          : "无法保存操作前的历史版本，已取消变更。请检查本机存储空间。",
      );
    }
    const state = get();
    if (
      state.snapshot !== before.snapshot ||
      state.projectId !== before.projectId ||
      state.conflict ||
      state.outdated
    ) {
      throw new Error("项目已变化，请重新预览。");
    }
    recordedBeforeDeletion.add(before.snapshot);
    commit(vfs, {
      selectedPath: state.selectedPath && vfs.has(state.selectedPath) ? state.selectedPath : null,
      ...changes,
    });
  }

  function current() {
    return VirtualFileSystem.fromSnapshot(get().snapshot);
  }

  return {
    ...createInitialState(),
    projectId: crypto.randomUUID(),
    historyError: false,
    recent: [],
    saveStatus: "pending",
    user: null,
    revision: null,
    saveError: "",
    conflict: false,
    loadGeneration: 0,
    outdated: false,
    past: [],
    future: [],
    async reloadLocal() {
      const state = get();
      if (state.user || pending) throw new Error("请等保存完成后再加载。");
      const latest = await readProject(state.projectId);
      if (get().projectId !== state.projectId || get().snapshot !== state.snapshot || pending) {
        throw new Error("当前窗口已有修改。");
      }
      switchProject(state.projectId, latest, latest.revision ?? null);
    },
    async importBackup(project) {
      await flushProject();
      switchProject(crypto.randomUUID(), {
        ...capture(project),
        projectName: `${project.projectName}（恢复副本）`,
      });
    },
    undo() {
      const state = get();
      const previous = state.past.at(-1);
      if (!previous) return;
      lastEdit.key = "";
      set({
        ...restore(previous),
        past: state.past.slice(0, -1),
        future: [...state.future, capture(state)],
      });
    },
    redo() {
      const state = get();
      const next = state.future.at(-1);
      if (!next) return;
      lastEdit.key = "";
      set({
        ...restore(next),
        past: [...state.past, capture(state)],
        future: state.future.slice(0, -1),
      });
    },
    async openProject(id) {
      const { user } = get();
      if (user) {
        const project = await readCloudProject(user, id);
        await flushProject();
        switchProject(id, project, project.revision);
      } else {
        await flushProject();
        const project = await readProject(id, true);
        switchProject(id, project, project.revision ?? null);
        set({ recent: await listRecentProjects() });
      }
    },
    async uploadLocal(id) {
      const { user } = get();
      if (!user) return;
      const project = await readProject(id);
      await flushProject();
      const summary = await saveCloudProject(user, crypto.randomUUID(), capture(project), null);
      set({ recent: [summary, ...get().recent] });
      switchProject(summary.id, project, summary.revision);
    },
    async initProject(settings, imported) {
      const vfs = imported ?? createEmptyAddonProject(settings);
      setProjectIcon(vfs, settings.icon);
      await flushProject();
      switchProject(crypto.randomUUID(), {
        projectName: settings.name,
        namespace: settings.namespace,
        selectedPath: null,
        snapshot: vfs.toSnapshot(),
      });
    },
    updateSettings(settings, migrate) {
      const vfs = current();
      updateProjectSettings(
        vfs,
        { ...readProjectSettings(vfs), namespace: get().namespace },
        settings,
        migrate,
      );
      commit(vfs, { projectName: settings.name, namespace: settings.namespace });
    },
    changeTexture({ itemPath, path, png, replace }) {
      if (!itemPath && !png) {
        get().selectFile(path);
        return;
      }
      const vfs = current();
      const target = png ? writeTexture(vfs, path, png, replace) : path;
      if (itemPath && !replace) bindItemTexture(vfs, get().namespace, itemPath, target);
      commit(vfs, { selectedPath: itemPath ?? target });
    },
    async deleteTexture(assetId) {
      const vfs = current();
      const result = deleteTextureAsset(vfs, assetId);
      await commitWithHistory(vfs);
      return result;
    },
    async cleanupTextures() {
      const vfs = current();
      const result = cleanupUnusedTextures(vfs);
      if (result.removedFiles.length || result.removedAtlasKeys.length)
        await commitWithHistory(vfs);
      return result;
    },
    selectFile(path, focusRange) {
      lastEdit.key = "";
      set({ selectedPath: path, focusRange });
    },
    updateTextFile(path, content) {
      const vfs = current();
      if (vfs.readText(path) === content) return;
      vfs.writeText(path, content);
      commit(vfs, {}, path);
    },
    addItem(input) {
      const vfs = current();
      const created = addItemToVfs(vfs, { ...input, namespace: get().namespace });
      commit(vfs, { selectedPath: created.itemPath });
    },
    addItemFromTemplate(input) {
      const vfs = current();
      const created = createItemFromTemplate(vfs, { ...input, namespace: get().namespace });
      commit(vfs, { selectedPath: created.itemPath });
      return created.itemPath;
    },
    async applyResourceChange({ base, result, selectedPath, projectName, namespace }) {
      const state = get();
      if (state.snapshot !== base || state.conflict || state.outdated)
        throw new Error("版本已变化，请先解决冲突并重新预览。");
      const changes: Partial<Omit<ProjectData, "snapshot">> = {};
      if (selectedPath !== undefined) changes.selectedPath = selectedPath;
      if (projectName !== undefined) changes.projectName = projectName;
      if (namespace !== undefined) changes.namespace = namespace;
      await commitWithHistory(VirtualFileSystem.fromSnapshot(result), changes, false);
    },
    saveRecipe(recipe, path, keepSelection) {
      const vfs = current();
      const target = writeRecipe(vfs, recipe, path);
      commit(vfs, keepSelection ? {} : { selectedPath: target });
    },
    removeRecipe(path) {
      if (!isRecipeFilePath(path)) return;
      const vfs = current();
      vfs.delete(path);
      commit(vfs, { selectedPath: get().selectedPath === path ? null : get().selectedPath });
    },
    setItemComponentValue(path, id, value) {
      const vfs = current();
      setItemComponent(vfs, path, id, value);
      commit(vfs, {}, path + ":" + id);
    },
    deleteItemComponent(path, id) {
      const vfs = current();
      removeItemComponent(vfs, path, id);
      commit(vfs);
    },
    patchItemMeta(path, patch) {
      const vfs = current();
      updateItemMeta(vfs, path, patch);
      commit(vfs, {}, path + ":" + Object.keys(patch).join());
    },
    applySnapshot(snapshot) {
      const vfs = VirtualFileSystem.fromSnapshot(snapshot);
      const selected = get().selectedPath;
      commit(vfs, {
        selectedPath: selected && vfs.has(selected) ? selected : (vfs.listFiles()[0] ?? null),
      });
    },
    restoreVersion(project) {
      const { projectName, namespace, selectedPath, snapshot } = project;
      commit(VirtualFileSystem.fromSnapshot(snapshot), { projectName, namespace, selectedPath });
    },
    exportArchive() {
      return exportMcaddon(current());
    },
  };
});

// Serialize writes so each edit uses the revision returned by the preceding save.
let localUpdates: BroadcastChannel | undefined;
let pending: Promise<void> | undefined;
let timer: number | undefined;
export async function flushProject(): Promise<void> {
  window.clearTimeout(timer);
  while (pending) await pending;
  const state = useProjectStore.getState();
  if (state.saveStatus === "saved") return;
  const write = state.user
    ? saveCloudProject(state.user, state.projectId, capture(state), state.revision)
    : saveProject(state.projectId, capture(state), state.revision);
  pending = write
    .then((summary) => {
      if (!state.user) localUpdates?.postMessage({ id: summary.id, revision: summary.revision });
      useProjectStore.setState((current) => ({
        recent: [summary, ...current.recent.filter((item) => item.id !== summary.id)],
        revision: summary.revision,
        outdated: false,
        saveError: "",
        conflict: false,
        saveStatus:
          current.snapshot === state.snapshot && current.selectedPath === state.selectedPath
            ? "saved"
            : "pending",
      }));
    })
    .catch((err) => {
      const saveError =
        state.user || err instanceof LocalConflict
          ? err instanceof Error
            ? err.message
            : "云端保存失败，请检查网络连接。"
          : "本地保存失败，请检查浏览器存储空间或导出备份。";
      useProjectStore.setState({
        saveStatus: "error",
        saveError,
        conflict: err instanceof LocalConflict || (err instanceof CloudError && err.status === 409),
      });
      throw new Error(saveError);
    })
    .finally(() => {
      pending = undefined;
    });
  await pending;
  if (useProjectStore.getState().saveStatus === "pending") await flushProject();
}

export async function saveConflictCopy() {
  const state = useProjectStore.getState();
  if (!state.conflict || pending) return;
  useProjectStore.setState({
    projectId: crypto.randomUUID(),
    projectName: `${state.projectName}（副本）`,
    outdated: false,
    revision: null,
    conflict: false,
    saveStatus: "pending",
    saveError: "",
  });
  await flushProject();
}

export async function initializeProjects() {
  const user = await currentUser().catch(() => null);
  useProjectStore.setState({ user });
  try {
    const recent = user ? await listCloudProjects(user) : await listRecentProjects();
    const latest = recent[0];
    useProjectStore.setState({ recent });
    if (latest) {
      const project = user ? await readCloudProject(user, latest.id) : await readProject(latest.id);
      useProjectStore.setState({
        ...restore(capture(project)),
        projectId: latest.id,
        saveStatus: "saved",
        revision: project.revision ?? null,
      });
    } else await flushProject();
  } catch (err) {
    if (user) throw err;
    useProjectStore.setState({
      saveStatus: "error",
      saveError: "本地项目加载失败，请检查浏览器存储空间。",
    });
  }
  if (!user && typeof BroadcastChannel !== "undefined") {
    localUpdates = new BroadcastChannel("mc-studio-local-projects");
    localUpdates.onmessage = ({ data }) => {
      const state = useProjectStore.getState();
      if (data.id === state.projectId && state.revision !== data.revision) {
        useProjectStore.setState({ outdated: true });
      }
    };
  }
  const unsaved = () =>
    useProjectStore.getState().saveStatus !== "saved" || !!useDraftStore.getState().active;
  window.addEventListener("storage", (event) => {
    if (event.key !== "studio-account" || event.newValue === (user?.id ?? "")) return;
    if (!unsaved()) window.location.reload();
  });
  useProjectStore.subscribe((current, previous) => {
    if (
      current.projectId === previous.projectId &&
      current.loadGeneration === previous.loadGeneration &&
      current.snapshot !== previous.snapshot &&
      current.past !== previous.past &&
      !recordedBeforeDeletion.delete(previous.snapshot)
    ) {
      void saveVersion(previous, capture(previous)).then(
        () => {
          if (useProjectStore.getState().historyError)
            useProjectStore.setState({ historyError: false });
        },
        () => useProjectStore.setState({ historyError: true }),
      );
    }
    if (current.snapshot === previous.snapshot && current.selectedPath === previous.selectedPath)
      return;
    if (current.saveStatus === "saved" && current.loadGeneration !== previous.loadGeneration)
      return;
    if (current.conflict) return;
    useProjectStore.setState({ saveStatus: "pending" });
    if (pending) return;
    if (user) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void flushProject().catch(() => {}), 600);
    } else void flushProject().catch(() => {});
  });
  // Register after autosave so each checkpoint reflects the latest status.
  // Coalesce the unregister/register pair of a React layout effect into one write.
  let queued = false;
  let hasCheckpoint = false;
  function queueCheckpoint() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const state = useProjectStore.getState();
      const draft = useDraftStore.getState().active?.data;
      // Keep an existing draft until the handoff to primary storage commits.
      const needed =
        !!draft ||
        state.saveStatus === "error" ||
        ((!!state.user || hasCheckpoint) && state.saveStatus === "pending");
      if (!needed && !hasCheckpoint) return;
      hasCheckpoint = needed;
      void checkpoint(user?.id ?? "guest", needed ? makeBackup(state, draft) : undefined).then(
        () => useDraftStore.setState({ recoveryError: false }),
        () => useDraftStore.setState({ recoveryError: true }),
      );
    });
  }
  useProjectStore.subscribe((next, last) => {
    if (next.snapshot !== last.snapshot || next.saveStatus !== last.saveStatus) queueCheckpoint();
  });
  useDraftStore.subscribe((next, last) => {
    if (next.active !== last.active) queueCheckpoint();
  });
  window.addEventListener("beforeunload", (event) => {
    if (unsaved()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
}
