import type { VfsSnapshot } from "@mc-studio/bedrock";

export interface ProjectData {
  projectName: string;
  namespace: string;
  selectedPath: string | null;
  snapshot: VfsSnapshot;
}

export interface RecentProject {
  id: string;
  projectName: string;
  namespace: string;
  updatedAt: number;
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mc-addon-studio", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("projects");
        request.result.createObjectStore("recent", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    connection.catch(() => {
      connection = undefined;
    });
  }
  return connection;
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listRecentProjects(): Promise<RecentProject[]> {
  const db = await database();
  const recent: RecentProject[] = await read(
    db.transaction("recent").objectStore("recent").getAll(),
  );
  return recent.sort((a, b) => b.updatedAt - a.updatedAt);
}

export type LocalProject = ProjectData & { revision?: string };

export class LocalConflict extends Error {
  constructor() {
    super("其他窗口已更新此项目。当前修改尚未写入，请另存副本或备份后重新加载。");
  }
}

export async function readProject(id: string, markOpened = false): Promise<LocalProject> {
  const db = await database();
  const project = await read(db.transaction("projects").objectStore("projects").get(id));
  if (!project) throw new Error("找不到本地项目。");
  // Reopening a project changes its position in the recent list, not its content
  // revision. Never write a stale snapshot back just to move it to the top.
  if (markOpened) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("recent", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const recent = tx.objectStore("recent");
      const row = recent.get(id);
      row.onsuccess = () => {
        if (row.result) recent.put({ ...row.result, updatedAt: Date.now() });
      };
    });
  }
  return project;
}

export async function saveProject(id: string, data: ProjectData, expected: string | null) {
  const db = await database();
  const revision = crypto.randomUUID();
  const summary = {
    revision,
    id,
    projectName: data.projectName,
    namespace: data.namespace,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["projects", "recent"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const projects = tx.objectStore("projects");
    // Compare and put inside ONE readwrite transaction. Older records have no
    // revision, so the first successful edit upgrades them without a migration.
    const prior = projects.get(id);
    prior.onsuccess = () => {
      if ((prior.result?.revision ?? null) !== expected) {
        reject(new LocalConflict());
        tx.abort();
        return;
      }
      projects.put({ ...data, revision }, id);
      tx.objectStore("recent").put(summary);
    };
  });
  return summary;
}
