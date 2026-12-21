import {
  ITEM_COMPONENT_CATALOG,
  TARGET_BEDROCK_VERSION,
  TARGET_FORMAT_VERSION,
  type VirtualFileSystem,
  addItemToVfs,
  removeItemComponent,
  setItemComponent,
  validateProject,
} from "@mc-studio/bedrock";
import { tool } from "ai";
import { z } from "zod";

export const BEDROCK_SYSTEM_PROMPT = `You are a Minecraft Bedrock Edition Addon engineering assistant.
Target Minecraft version: ${TARGET_BEDROCK_VERSION} (format_version: "${TARGET_FORMAT_VERSION}").

Rules:
1. Always inspect existing files with list_files / read_file before modifying them.
2. Prefer structured builders (add_item, set_item_component, remove_item_component) over hand-writing JSON so textures, localization, and schemas stay valid.
3. After making any changes, ALWAYS call validate_project and fix all errors before giving your final reply.
4. Explain briefly in Chinese what files or components were created or modified.`;

export function createBedrockAiTools(vfs: VirtualFileSystem) {
  return {
    list_files: tool({
      description: "List all file paths currently inside the addon project VFS.",
      parameters: z.object({
        prefix: z.string().optional().describe("Optional path prefix filter, e.g. 'BP/' or 'RP/'"),
      }),
      execute: async ({ prefix }) => ({
        files: vfs.listFiles(prefix),
      }),
    }),

    read_file: tool({
      description: "Read a UTF-8 text file from the addon project VFS.",
      parameters: z.object({
        path: z.string().describe("Relative VFS path, e.g. 'BP/manifest.json'"),
      }),
      execute: async ({ path }) => {
        const content = vfs.readText(path);
        if (content === undefined) {
          return { found: false, error: `File not found: ${path}` };
        }
        return { found: true, content };
      },
    }),

    write_file: tool({
      description: "Create or overwrite a UTF-8 text file (JSON, lang, script) in the VFS.",
      parameters: z.object({
        path: z.string().describe("Relative VFS path, e.g. 'BP/items/fire_sword.json'"),
        content: z.string().describe("Full file content"),
      }),
      execute: async ({ path, content }) => {
        vfs.writeText(path, content);
        return { ok: true, path };
      },
    }),

    add_item: tool({
      description:
        "Create a standard Minecraft Bedrock item with synced item_texture.json, localization (.lang), and placeholder PNG.",
      parameters: z.object({
        namespace: z.string().describe("Project namespace, lowercase letters/digits/underscores"),
        id: z.string().describe("Item short id, e.g. 'fire_sword'"),
        displayNameZh: z.string().describe("Chinese display name"),
        displayNameEn: z.string().optional().describe("English display name"),
        category: z.enum(["equipment", "items", "nature", "construction"]).optional(),
        maxStackSize: z.number().int().min(1).max(64).optional(),
        damage: z.number().int().min(0).optional(),
        durability: z.number().int().min(1).optional(),
        handEquipped: z.boolean().optional(),
      }),
      execute: async (input) => addItemToVfs(vfs, input),
    }),

    list_item_components: tool({
      description:
        "List supported Bedrock item components with their Chinese descriptions and default shapes.",
      parameters: z.object({}),
      execute: async () => ({
        components: ITEM_COMPONENT_CATALOG.map((c) => ({
          id: c.id,
          label: c.label,
          summary: c.summary,
          defaultValue: c.defaultValue,
        })),
      }),
    }),

    set_item_component: tool({
      description: "Add or update a single Bedrock component on an existing BP/items/*.json file.",
      parameters: z.object({
        path: z.string().describe("Item file path, e.g. 'BP/items/ruby_sword.json'"),
        componentId: z
          .string()
          .describe("Component id, e.g. 'minecraft:damage' or 'minecraft:food'"),
        value: z
          .unknown()
          .describe("Valid JSON value matching the Bedrock 1.21.50 component schema"),
      }),
      execute: async ({ path, componentId, value }) => {
        setItemComponent(vfs, path, componentId, value);
        return { ok: true, path, componentId };
      },
    }),

    remove_item_component: tool({
      description: "Remove a component from an existing BP/items/*.json file.",
      parameters: z.object({
        path: z.string().describe("Item file path, e.g. 'BP/items/ruby_sword.json'"),
        componentId: z.string().describe("Component id to remove"),
      }),
      execute: async ({ path, componentId }) => {
        removeItemComponent(vfs, path, componentId);
        return { ok: true, path, componentId };
      },
    }),

    validate_project: tool({
      description:
        "Run JSON Schema and cross-file reference validation across the entire BP/RP project.",
      parameters: z.object({}),
      execute: async () => validateProject(vfs),
    }),
  };
}
