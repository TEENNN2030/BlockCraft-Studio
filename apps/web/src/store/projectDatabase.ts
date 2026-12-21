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

export async function readProject(id: string): Promise<ProjectData> {
  const db = await database();
  const project = await read(db.transaction("projects").objectStore("projects").get(id));
  if (!project) throw new Error("找不到本地项目。");
  return project;
}

export async function saveProject(id: string, data: ProjectData) {
  const db = await database();
  const summary: RecentProject = {
    id,
    projectName: data.projectName,
    namespace: data.namespace,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["projects", "recent"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore("projects").put(data, id);
    tx.objectStore("recent").put(summary);
  });
  return summary;
}
