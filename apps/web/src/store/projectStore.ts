import {
  type CreateItemFromTemplateInput,
  type ItemDefinitionInput,
  type ItemMenuCategory,
  type ProjectSettings,
  type Recipe,
  type ValidationResult,
  type VfsSnapshot,
  type WriteRecipeOptions,
  VirtualFileSystem,
  addItemToVfs,
  bindItemTexture,
  createEmptyAddonProject,
  createItemFromTemplate,
  deleteItemFile,
  exportMcaddon,
  isRecipeFilePath,
  readProjectSettings,
  removeItemComponent,
  setItemComponent,
  setProjectIcon,
  updateItemMeta,
  updateProjectSettings,
  validateProject,
  writeRecipe,
  writeTexture,
} from "@mc-studio/bedrock";
import { create } from "zustand";
import { saveVersion } from "./history.js";
import {
  type CloudUser,
  CloudError,
  currentUser,
  listCloudProjects,
  readCloudProject,
  saveCloudProject,
} from "./cloudApi.js";

import {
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
  validation: ValidationResult;
  initProject: (settings: ProjectSettings, imported?: VirtualFileSystem) => Promise<void>;
  focusRange?: { start: number; end: number };
  selectFile: (path: string, focusRange?: ProjectState["focusRange"]) => void;
  updateTextFile: (path: string, content: string) => void;
  addItem: (input: Omit<ItemDefinitionInput, "namespace">) => void;
  addItemFromTemplate: (input: Omit<CreateItemFromTemplateInput, "namespace">) => string;
  removeItem: (path: string) => void;
  saveRecipe: (
    recipe: Recipe,
    path?: string,
    keepSelection?: boolean,
    options?: WriteRecipeOptions,
  ) => void;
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
    validation: validateProject(vfs),
  };
}

function capture({ projectName, namespace, selectedPath, snapshot }: ProjectData): ProjectData {
  return { projectName, namespace, selectedPath, snapshot };
}

function restore(project: ProjectData) {
  return {
    ...project,
    validation: validateProject(VirtualFileSystem.fromSnapshot(project.snapshot)),
  };
}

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
      validation: validateProject(vfs),
      past: merge ? state.past : [...state.past.slice(-49), capture(state)],
      future: [],
    });
  }

  function switchProject(projectId: string, project: ProjectData, revision: string | null = null) {
    lastEdit.key = "";
    set({
      ...restore(capture(project)),
      focusRange: undefined,
      projectId,
      revision,
      past: [],
      future: [],
      saveStatus: revision ? "saved" : "pending",
      saveError: "",
      conflict: false,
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
    past: [],
    future: [],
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
        const project = await readProject(id);
        await flushProject();
        switchProject(id, project);
      }
    },
    async uploadLocal(id) {
      const { user } = get();
      if (!user) return;
      const project = await readProject(id);
      await flushProject();
      const summary = await saveCloudProject(user, crypto.randomUUID(), project, null);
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
    removeItem(path) {
      const vfs = current();
      deleteItemFile(vfs, path);
      commit(vfs, { selectedPath: get().selectedPath === path ? null : get().selectedPath });
    },
    saveRecipe(recipe, path, keepSelection, options) {
      const vfs = current();
      const target = writeRecipe(vfs, recipe, path, options);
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
let pending: Promise<void> | undefined;
let timer: number | undefined;
export async function flushProject(): Promise<void> {
  window.clearTimeout(timer);
  while (pending) await pending;
  const state = useProjectStore.getState();
  if (state.saveStatus === "saved") return;
  const write = state.user
    ? saveCloudProject(state.user, state.projectId, capture(state), state.revision)
    : saveProject(state.projectId, capture(state));
  pending = write
    .then((summary) => {
      useProjectStore.setState((current) => ({
        recent: [summary, ...current.recent.filter((item) => item.id !== summary.id)],
        revision: "revision" in summary ? String(summary.revision) : null,
        saveError: "",
        conflict: false,
        saveStatus:
          current.snapshot === state.snapshot && current.selectedPath === state.selectedPath
            ? "saved"
            : "pending",
      }));
    })
    .catch((err) => {
      const saveError = state.user
        ? err instanceof Error
          ? err.message
          : "云端保存失败，请检查网络连接。"
        : "本地保存失败，请检查浏览器存储空间或导出备份。";
      useProjectStore.setState({
        saveStatus: "error",
        saveError,
        conflict: err instanceof CloudError && err.status === 409,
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
    projectName: state.projectName + "（副本）",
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
        revision: "revision" in project ? String(project.revision) : null,
      });
    } else await flushProject();
  } catch (err) {
    if (user) throw err;
    useProjectStore.setState({
      saveStatus: "error",
      saveError: "本地项目加载失败，请检查浏览器存储空间。",
    });
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== "studio-account" || event.newValue === (user?.id ?? "")) return;
    if (useProjectStore.getState().saveStatus === "saved") window.location.reload();
  });
  useProjectStore.subscribe((current, previous) => {
    if (
      current.projectId === previous.projectId &&
      current.snapshot !== previous.snapshot &&
      current.past !== previous.past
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
    if (current.projectId !== previous.projectId && current.saveStatus === "saved") return;
    if (current.conflict) return;
    useProjectStore.setState({ saveStatus: "pending" });
    if (pending) return;
    if (user) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void flushProject().catch(() => {}), 600);
    } else void flushProject().catch(() => {});
  });
  window.addEventListener("beforeunload", (event) => {
    if (useProjectStore.getState().saveStatus !== "saved") event.preventDefault();
  });
}
