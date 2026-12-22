import {
  ITEM_TEMPLATES,
  type ItemTemplateId,
  MAX_TEXTURE_DIMENSION,
  type Recipe,
  isItemFilePath,
  isRecipeFilePath,
  normalizeVfsPath,
  readRecipe,
} from "@mc-studio/bedrock";
import type { DependencyDraft } from "../components/Dependencies.js";
import type { ProjectData } from "./projectDatabase.js";

export type EditorDraft =
  | {
      kind: "project";
      mode: "new" | "settings";
      name: string;
      ns: string;
      version: string;
      description: string;
      migrate: boolean;
      icon?: string | null;
      dependencies?: DependencyDraft;
    }
  | { kind: "recipe"; path?: string; recipe: Recipe }
  | {
      kind: "texture";
      path?: string;
      itemPath?: string;
      name: string;
      mode: "update" | "saveAs";
      width: number;
      height: number;
      rgba: string;
    }
  | { kind: "item"; template: ItemTemplateId; id: string; zh: string; en: string };

export interface ProjectBackup {
  format: "BlockCraft/1";
  savedAt: number;
  project: ProjectData;
  draft?: EditorDraft;
}

// Whitelist fields: the store also contains account data, revisions and history.
export function makeBackup(
  { projectName, namespace, selectedPath, snapshot }: ProjectData,
  draft?: EditorDraft,
): ProjectBackup {
  return {
    format: "BlockCraft/1",
    savedAt: Date.now(),
    project: { projectName, namespace, selectedPath, snapshot },
    draft,
  };
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("工程备份损坏或格式不支持，当前项目未被替换。");
}

// Before the upstream reset, furnace and shapeless drafts used different
// shapes. Normalize both file backups and existing IndexedDB checkpoints.
export function normalizeRecipe(
  r: Recipe & { input?: string; ingredients?: { item: string; count?: number }[] },
): Recipe {
  check(r && typeof r.identifier === "string" && typeof r.output === "string");
  check(Array.isArray(r.stations) && r.stations.every((s) => typeof s === "string"));
  check(["shaped", "shapeless", "furnace"].includes(r.kind));
  if (r.slots === undefined && r.kind !== "shaped") {
    check(Number.isFinite(r.count) || r.kind === "furnace");
    const slots: string[] = [];
    if (r.kind === "furnace") {
      check(typeof r.input === "string");
      slots.push(r.input);
    } else {
      check(Array.isArray(r.ingredients));
      for (const entry of r.ingredients) {
        const count = entry.count ?? 1;
        check(
          typeof entry.item === "string" &&
            Number.isInteger(count) &&
            count >= 1 &&
            slots.length + count <= 9,
        );
        for (let i = 0; i < count; i++) slots.push(entry.item);
      }
    }
    while (slots.length < 9) slots.push("");
    return {
      kind: r.kind,
      identifier: r.identifier,
      stations: r.stations,
      output: r.output,
      slots,
      count: r.kind === "furnace" ? 1 : r.count,
    };
  }
  check(Number.isFinite(r.count));
  check(
    Array.isArray(r.slots) && r.slots.length === 9 && r.slots.every((s) => typeof s === "string"),
  );
  return r;
}

// Check the storage envelope, NOT game validity. Even a partially typed manifest
// must survive a backup/restore round trip.
export function parseBackup(text: string): ProjectBackup {
  const backup = JSON.parse(text) as ProjectBackup;
  check(backup?.format === "BlockCraft/1" && Number.isFinite(backup.savedAt));
  const { project, draft } = backup;
  check(
    project && typeof project.projectName === "string" && typeof project.namespace === "string",
  );
  const { snapshot, selectedPath } = project;
  check(
    snapshot?.version === 1 &&
      snapshot.files &&
      typeof snapshot.files === "object" &&
      !Array.isArray(snapshot.files),
  );
  const files = snapshot.files;
  for (const [path, entry] of Object.entries(files)) {
    check(path !== "__proto__" && normalizeVfsPath(path) === path && entry);
    if (entry.kind === "text") check(typeof entry.content === "string");
    else {
      check(entry.kind === "binary" && typeof entry.base64 === "string");
      atob(entry.base64);
    }
  }
  check(selectedPath === null || typeof selectedPath === "string");
  if (draft !== undefined) {
    if (draft.kind === "project") {
      check(draft.mode === "new" || draft.mode === "settings");
      check(
        [draft.name, draft.ns, draft.version, draft.description].every(
          (s) => typeof s === "string",
        ),
      );
      check(
        typeof draft.migrate === "boolean" &&
          (draft.icon == null || typeof draft.icon === "string"),
      );
      if (draft.dependencies) {
        for (const pack of [draft.dependencies.BP, draft.dependencies.RP]) {
          check(pack && typeof pack.uuid === "string" && typeof pack.version === "string");
          check(
            Array.isArray(pack.rows) &&
              pack.rows.every(
                (row) => row && typeof row.id === "string" && typeof row.version === "string",
              ),
          );
        }
      }
    } else if (draft.kind === "recipe") {
      draft.recipe = normalizeRecipe(draft.recipe);
      if (draft.path !== undefined) {
        const source = files[draft.path];
        check(isRecipeFilePath(draft.path) && source?.kind === "text");
        readRecipe(source.content);
      }
    } else if (draft.kind === "texture") {
      check(
        [draft.width, draft.height].every(
          (n) => Number.isInteger(n) && n >= 1 && n <= MAX_TEXTURE_DIMENSION,
        ),
      );
      check(
        typeof draft.rgba === "string" &&
          atob(draft.rgba).length === draft.width * draft.height * 4,
      );
      check(typeof draft.name === "string" && (draft.mode === "saveAs" || draft.mode === "update"));
      check(
        draft.path === undefined ||
          (/^RP\/textures\/.+\.png$/i.test(draft.path) && files[draft.path]?.kind === "binary"),
      );
      check(
        draft.itemPath === undefined ||
          (isItemFilePath(draft.itemPath) && files[draft.itemPath]?.kind === "text"),
      );
    } else {
      check(draft.kind === "item" && ITEM_TEMPLATES.some((t) => t.id === draft.template));
      check([draft.id, draft.zh, draft.en].every((s) => typeof s === "string"));
    }
  }
  return backup;
}

export async function encodeBackup(backup: ProjectBackup) {
  const stream = new Blob([JSON.stringify(backup)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

export async function decodeBackup(file: Blob) {
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  return parseBackup(await new Response(stream).text());
}

export async function downloadBackup(backup: ProjectBackup) {
  const url = URL.createObjectURL(await encodeBackup(backup));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${backup.project.projectName}-${backup.savedAt}.bcstudio`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
