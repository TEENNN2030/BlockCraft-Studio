import { isItemFilePath, isRecipeFilePath } from "@mc-studio/bedrock";
import {
  Box,
  FolderClosed,
  Grid3X3,
  Images,
  Palette,
  Network,
  type LucideIcon,
} from "lucide-react";
import { ReferencesWorkspace } from "./components/ReferencesWorkspace.js";
import type { ComponentType } from "react";
import { FilesWorkspace } from "./components/FilesWorkspace.js";
import { ItemsWorkspace } from "./components/ItemsWorkspace.js";
import { RecipesWorkspace } from "./components/RecipesWorkspace.js";
import { TexturesWorkspace } from "./components/TexturesWorkspace.js";

export const groups = {
  content: "内容创作",
  resources: "资源管理",
  tools: "开发工具",
};

export type Section = "list" | "create" | "edit" | "code";
export type Navigate = (id: WorkspaceId, section?: Section) => void;

export interface WorkspaceProps {
  module: WorkspaceModule;
  section: Section;
  navigate: Navigate;
  paths: string[];
}

interface ModuleSpec {
  id: string;
  group: keyof typeof groups;
  label: string;
  icon: LucideIcon;
  matches: (path: string) => boolean;
  View: ComponentType<WorkspaceProps>;
}

// Register only ready modules. Navigation, overview counts and file routing share this list.
export const modules = [
  {
    id: "items",
    group: "content",
    label: "物品",
    icon: Box,
    matches: isItemFilePath,
    View: ItemsWorkspace,
  },
  {
    id: "recipes",
    group: "content",
    label: "合成配方",
    icon: Grid3X3,
    matches: isRecipeFilePath,
    View: RecipesWorkspace,
  },
  {
    id: "textures",
    group: "resources",
    label: "贴图编辑器",
    icon: Palette,
    matches: (path: string) => /^RP\/textures\/.+\.png$/i.test(path),
    View: TexturesWorkspace,
  },
  {
    id: "resources",
    group: "resources",
    label: "资源包文件",
    icon: Images,
    matches: (path: string) => path.startsWith("RP/"),
    View: FilesWorkspace,
  },
  {
    id: "references",
    group: "tools",
    label: "引用关系",
    icon: Network,
    matches: () => true,
    View: ReferencesWorkspace,
  },
  {
    id: "files",
    group: "tools",
    label: "项目文件",
    icon: FolderClosed,
    matches: () => true,
    View: FilesWorkspace,
  },
] as const satisfies readonly ModuleSpec[];

export type WorkspaceModule = (typeof modules)[number];
export type WorkspaceId = "overview" | WorkspaceModule["id"];
export const moduleGroups = Object.entries(groups)
  .map(([id, label]) => ({
    id,
    label,
    entries: modules.filter((entry) => entry.group === id),
  }))
  .filter((group) => group.entries.length);
