import { describe, expect, it } from "vitest";
import { buildModelUri, inferLanguage } from "../src/components/monaco/model.js";

describe("inferLanguage", () => {
  it("maps JSON files to the json language service", () => {
    expect(inferLanguage("BP/items/alpha_blade.json")).toBe("json");
    expect(inferLanguage("BP/manifest.json")).toBe("json");
  });

  it("maps scripts and falls back to plaintext", () => {
    expect(inferLanguage("BP/scripts/main.js")).toBe("javascript");
    expect(inferLanguage("BP/scripts/types.ts")).toBe("typescript");
    expect(inferLanguage("BP/functions/tick.mcfunction")).toBe("plaintext");
    expect(inferLanguage("README")).toBe("plaintext");
  });
});

describe("buildModelUri", () => {
  it("creates a distinct URI per project for the same file path", () => {
    const a = buildModelUri("project-a", "BP/items/alpha_blade.json");
    const b = buildModelUri("project-b", "BP/items/alpha_blade.json");
    expect(a).not.toBe(b);
    expect(a).toBe("inmemory://studio/project-a/BP/items/alpha_blade.json");
  });

  it("encodes segments so spaces and unicode survive Uri parsing", () => {
    expect(buildModelUri("p 1", "RP/textures/我的 贴图.png")).toBe(
      "inmemory://studio/p%201/RP/textures/%E6%88%91%E7%9A%84%20%E8%B4%B4%E5%9B%BE.png",
    );
  });

  it("keeps a stable placeholder for an empty project id", () => {
    expect(buildModelUri("", "BP/manifest.json")).toBe("inmemory://studio/project/BP/manifest.json");
  });
});
