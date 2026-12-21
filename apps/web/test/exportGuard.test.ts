import { describe, expect, it } from "vitest";
import {
  type VfsSnapshot,
  VirtualFileSystem,
  addItemToVfs,
  createEmptyAddonProject,
} from "@mc-studio/bedrock";
import { checkProjectForExport, decideExport } from "../src/store/exportGuard.js";

interface ItemJson {
  format_version: string;
  "minecraft:item": {
    description: { identifier: string };
    components: Record<string, unknown>;
  };
}

function createSnapshot(): VfsSnapshot {
  const vfs = createEmptyAddonProject({
    name: "Export Pack",
    description: "export guard tests",
    namespace: "myteam",
  });
  addItemToVfs(vfs, {
    namespace: "myteam",
    id: "ruby_sword",
    displayNameZh: "红宝石剑",
    category: "equipment",
    maxStackSize: 1,
    damage: 10,
    durability: 1200,
    handEquipped: true,
  });
  return vfs.toSnapshot();
}

function patchSnapshot(
  snapshot: VfsSnapshot,
  mutate: (components: Record<string, unknown>) => void,
): VfsSnapshot {
  const vfs = VirtualFileSystem.fromSnapshot(snapshot);
  const item = vfs.readJson<ItemJson>("BP/items/ruby_sword.json");
  mutate(item["minecraft:item"].components);
  vfs.writeJson("BP/items/ruby_sword.json", item);
  return vfs.toSnapshot();
}

describe("export guard", () => {
  it("allows a valid project to export without confirmation", () => {
    const { result, decision } = checkProjectForExport(createSnapshot());
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(decision).toEqual({ allowed: true, needsConfirmation: false, reason: "clean" });
  });

  it("blocks export when an Error exists", () => {
    const invalid = patchSnapshot(createSnapshot(), (c) => {
      c["minecraft:max_stack_size"] = 777;
    });
    const { result, decision } = checkProjectForExport(invalid);
    expect(result.valid).toBe(false);
    expect(result.counts.error).toBe(1);
    expect(decision).toEqual({ allowed: false, needsConfirmation: false, reason: "errors" });
  });

  it("blocks export for string damage and negative durability", () => {
    const stringDamage = patchSnapshot(createSnapshot(), (c) => {
      c["minecraft:damage"] = "abc";
    });
    expect(checkProjectForExport(stringDamage).decision.allowed).toBe(false);

    const negativeDurability = patchSnapshot(createSnapshot(), (c) => {
      c["minecraft:durability"] = { max_durability: -5 };
    });
    expect(checkProjectForExport(negativeDurability).decision.allowed).toBe(false);
  });

  it("requires confirmation when only warnings exist", () => {
    const warningOnly = patchSnapshot(createSnapshot(), (c) => {
      c["minecraft:max_stack_size"] = 16;
    });
    const { result, decision } = checkProjectForExport(warningOnly);
    expect(result.valid).toBe(true);
    expect(result.counts).toEqual({ error: 0, warning: 1, info: 0 });
    expect(decision).toEqual({ allowed: true, needsConfirmation: true, reason: "warnings" });
  });

  it("never blocks or requires confirmation for info messages", () => {
    const infoOnly = patchSnapshot(createSnapshot(), (c) => {
      c["minecraft:future_component"] = { anything: true };
    });
    const { result, decision } = checkProjectForExport(infoOnly);
    expect(result.valid).toBe(true);
    expect(result.counts).toEqual({ error: 0, warning: 0, info: 1 });
    expect(decision).toEqual({ allowed: true, needsConfirmation: false, reason: "clean" });
  });

  it("revalidates from scratch after the data changes", () => {
    const valid = createSnapshot();
    expect(checkProjectForExport(valid).decision.reason).toBe("clean");

    const invalid = patchSnapshot(valid, (c) => {
      c["minecraft:max_stack_size"] = 777;
    });
    expect(checkProjectForExport(invalid).decision.reason).toBe("errors");

    const fixed = patchSnapshot(invalid, (c) => {
      c["minecraft:max_stack_size"] = 1;
    });
    const afterFix = checkProjectForExport(fixed);
    expect(afterFix.decision.reason).toBe("clean");
    expect(afterFix.result.valid).toBe(true);
    expect(afterFix.result.issues).toEqual([]);
  });

  it("restores the previous validation result after undoing an edit", () => {
    const history: VfsSnapshot[] = [createSnapshot()];
    const baseline = checkProjectForExport(history[0] as VfsSnapshot);
    expect(baseline.decision.reason).toBe("clean");

    const edited = patchSnapshot(history[0] as VfsSnapshot, (c) => {
      c["minecraft:damage"] = "abc";
    });
    history.push(edited);
    const broken = checkProjectForExport(edited);
    expect(broken.decision.reason).toBe("errors");
    expect(broken.result.counts.error).toBe(1);

    // Simulate undo: drop the edited snapshot and validate the restored one.
    history.pop();
    const restored = checkProjectForExport(history[history.length - 1] as VfsSnapshot);
    expect(restored.decision).toEqual(baseline.decision);
    expect(restored.result.counts).toEqual(baseline.result.counts);
    expect(restored.result.issues).toEqual(baseline.result.issues);
  });

  it("blocks export when JSON syntax is broken", () => {
    const vfs = VirtualFileSystem.fromSnapshot(createSnapshot());
    vfs.writeText("BP/items/ruby_sword.json", '{ "format_version": "1.21.50", ');
    const { result, decision } = checkProjectForExport(vfs.toSnapshot());
    expect(decision.allowed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "JSON_SYNTAX")).toBe(true);
  });

  it("decideExport maps counts to the documented policy", () => {
    const base = { valid: true, issues: [] };
    expect(
      decideExport({ ...base, counts: { error: 0, warning: 0, info: 3 } }),
    ).toEqual({ allowed: true, needsConfirmation: false, reason: "clean" });
    expect(
      decideExport({ ...base, counts: { error: 0, warning: 2, info: 0 } }),
    ).toEqual({ allowed: true, needsConfirmation: true, reason: "warnings" });
    expect(
      decideExport({ ...base, valid: false, counts: { error: 1, warning: 2, info: 0 } }),
    ).toEqual({ allowed: false, needsConfirmation: false, reason: "errors" });
  });
});
