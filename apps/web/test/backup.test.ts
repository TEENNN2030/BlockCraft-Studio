import { emptyRecipe } from "@mc-studio/bedrock";
import { VirtualFileSystem, validateProject } from "@mc-studio/bedrock";
import { describe, expect, it } from "vitest";
import { decodeBackup, encodeBackup, makeBackup, parseBackup } from "../src/store/backup.js";
import { guardDraft, resolveLeave, useDraftStore } from "../src/store/editorDraft.js";

const project = {
  projectName: "草稿",
  namespace: "abc",
  selectedPath: "BP/manifest.json",
  snapshot: {
    version: 1 as const,
    files: {
      "BP/manifest.json": { kind: "text" as const, content: '{"header":' },
      "RP/textures/sample.png": { kind: "binary" as const, base64: "AQID" },
    },
  },
  user: { id: "not part of the project" },
  revision: "not part of the project",
};

describe("engineering backups", () => {
  it("round-trips malformed game JSON, binary data and a draft without account fields", async () => {
    expect(validateProject(VirtualFileSystem.fromSnapshot(project.snapshot)).valid).toBe(false);
    const backup = makeBackup(project, { kind: "recipe", recipe: emptyRecipe("abc") });
    const result = await decodeBackup(await encodeBackup(backup));
    expect(result).toEqual(backup);
    expect(result.project.snapshot).toEqual(project.snapshot);
    expect(result.project).not.toHaveProperty("user");
    expect(result.project).not.toHaveProperty("revision");
  });

  it("converts legacy Phase 1 furnace and shapeless drafts to the nine-slot editor", () => {
    const restore = (recipe: object) => {
      const backup = makeBackup(project);
      const draft = {
        kind: "recipe",
        recipe: {
          identifier: "abc:test",
          stations: ["furnace"],
          output: "minecraft:stick",
          ...recipe,
        },
      };
      const result = parseBackup(JSON.stringify({ ...backup, draft }));
      if (result.draft?.kind !== "recipe") throw new Error("missing draft");
      return result.draft.recipe;
    };
    const furnace = restore({ kind: "furnace", input: "minecraft:coal" });
    expect(furnace.slots[0]).toBe("minecraft:coal");
    expect(furnace.count).toBe(1);
    const shapeless = restore({
      kind: "shapeless",
      count: 3,
      ingredients: [{ item: "abc:foo", count: 2 }],
    });
    expect(shapeless.slots).toEqual(["abc:foo", "abc:foo", ...Array(7).fill("")]);
    expect(shapeless.count).toBe(3);
  });

  it("does not accept truncated archives, invalid file entries or malformed editor data", async () => {
    const backup = makeBackup(project);
    await expect(decodeBackup(new Blob(["not a backup"]))).rejects.toThrow();
    expect(() => parseBackup(JSON.stringify({ ...backup, format: "other" }))).toThrow();
    expect(() =>
      parseBackup(JSON.stringify({ ...backup, draft: { kind: "recipe", recipe: {} } })),
    ).toThrow();
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...backup,
          draft: { kind: "texture", width: 16, height: 16, rgba: "AA==" },
        }),
      ),
    ).toThrow();
    expect(() => parseBackup(JSON.stringify(backup).replace('"binary"', '"other"'))).toThrow();
  });

  it("never continues a destructive action after cancel or a failed editor save", () => {
    let allowed = false;
    let actions = 0;
    const run = () =>
      guardDraft(() => {
        actions++;
      });
    useDraftStore.setState({
      active: {
        data: { kind: "recipe", recipe: emptyRecipe("abc") },
        save: () => allowed,
        discard: () => {
          throw new Error("unexpected discard");
        },
      },
    });
    run();
    resolveLeave("stay");
    run();
    resolveLeave("save");
    expect(actions).toBe(0);
    expect(useDraftStore.getState().active).toBeDefined();
    allowed = true;
    run();
    resolveLeave("save");
    expect(actions).toBe(1);
    expect(useDraftStore.getState().active).toBeUndefined();
  });
});
