import type { ProjectBackup } from "./backup.js";

// A fresh key per page (including duplicated tabs). Never delete another
// window's checkpoint on a successful autosave or a deliberate discard.
const writer = crypto.randomUUID();
let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("mc-addon-studio-recovery", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("backups");
        req.result.createObjectStore("summaries");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    connection.catch(() => {
      connection = undefined;
    });
  }
  return connection;
}

export interface Checkpoint {
  id: string;
  name: string;
  time: number;
}

export async function checkpoint(owner: string, backup?: ProjectBackup, id: string = writer) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["backups", "summaries"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const key = [owner, id];
    if (backup) {
      tx.objectStore("backups").put(backup, key);
      tx.objectStore("summaries").put(
        { id, name: backup.project.projectName, time: backup.savedAt },
        key,
      );
    } else {
      tx.objectStore("backups").delete(key);
      tx.objectStore("summaries").delete(key);
    }
  });
}

export async function listCheckpoints(owner: string) {
  const db = await database();
  return new Promise<Checkpoint[]>((resolve, reject) => {
    const range = IDBKeyRange.bound([owner], [owner, []]);
    const req = db.transaction("summaries").objectStore("summaries").getAll(range);
    req.onsuccess = () =>
      resolve(
        (req.result as Checkpoint[]).filter((c) => c.id !== writer).sort((a, b) => b.time - a.time),
      );
    req.onerror = () => reject(req.error);
  });
}

export async function readCheckpoint(owner: string, id: string) {
  const db = await database();
  return new Promise<ProjectBackup>((resolve, reject) => {
    const req = db.transaction("backups").objectStore("backups").get([owner, id]);
    req.onsuccess = () =>
      req.result ? resolve(req.result) : reject(new Error("此草稿已被保存或移除。"));
    req.onerror = () => reject(req.error);
  });
}
