import type { ProjectData } from "./projectDatabase.js";

export const historyLimit = 20;
type Scope = { user: { id: string } | null; projectId: string };
export type HistoryKey = [string, string, number, string];
let connection: Promise<IDBDatabase> | undefined;

// Keep optional snapshots independent of the primary project database.
function historyDb() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mc-addon-studio-history", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("versions");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    connection.catch(() => {
      connection = undefined;
    });
  }
  return connection;
}

function range({ user, projectId }: Scope) {
  const prefix = [user?.id ?? "guest", projectId];
  return IDBKeyRange.bound(prefix, [...prefix, []]);
}

export async function saveVersion(scope: Scope, data: ProjectData) {
  const key: HistoryKey = [
    scope.user?.id ?? "guest",
    scope.projectId,
    Date.now(),
    crypto.randomUUID(),
  ];
  const db = await historyDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("versions", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("versions");
    store.add(data, key);
    const keys = store.getAllKeys(range(scope));
    keys.onsuccess = () => {
      for (const old of keys.result.slice(0, -historyLimit)) store.delete(old);
    };
  });
}

export async function listVersions(scope: Scope) {
  const db = await historyDb();
  return new Promise<HistoryKey[]>((resolve, reject) => {
    const keys = db.transaction("versions").objectStore("versions").getAllKeys(range(scope));
    keys.onsuccess = () => resolve(keys.result.reverse() as HistoryKey[]);
    keys.onerror = () => reject(keys.error);
  });
}

export async function readVersion(key: HistoryKey) {
  const db = await historyDb();
  return new Promise<ProjectData>((resolve, reject) => {
    const request = db.transaction("versions").objectStore("versions").get(key);
    request.onsuccess = () =>
      request.result ? resolve(request.result) : reject(new Error("该版本已过期。"));
    request.onerror = () => reject(request.error);
  });
}
