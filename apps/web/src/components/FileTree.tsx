import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

interface FolderTreeNode {
  kind: "folder";
  name: string;
  path: string;
  children: TreeNode[];
}

interface FileTreeNode {
  kind: "file";
  name: string;
  path: string;
}

type TreeNode = FolderTreeNode | FileTreeNode;

interface FileTreeProps {
  title: string;
  paths: string[];
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

function buildTree(paths: string[]): { nodes: TreeNode[]; allFolderPaths: string[] } {
  const root: FolderTreeNode = { kind: "folder", name: "", path: "", children: [] };
  const folderMap = new Map<string, FolderTreeNode>();
  folderMap.set("", root);

  for (const fullPath of paths) {
    const parts = fullPath.split("/");
    let currentFolder = root;
    let accum = "";

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part) continue;
      const isLast = i === parts.length - 1;
      accum = accum ? `${accum}/${part}` : part;

      if (isLast) {
        currentFolder.children.push({ kind: "file", name: part, path: fullPath });
      } else {
        let nextFolder = folderMap.get(accum);
        if (!nextFolder) {
          nextFolder = { kind: "folder", name: part, path: accum, children: [] };
          folderMap.set(accum, nextFolder);
          currentFolder.children.push(nextFolder);
        }
        currentFolder = nextFolder;
      }
    }
  }

  function sortNodes(nodes: TreeNode[]): TreeNode[] {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.kind === "folder") {
        sortNodes(node.children);
      }
    }
    return nodes;
  }

  sortNodes(root.children);
  const allFolderPaths = Array.from(folderMap.keys()).filter(Boolean);
  return { nodes: root.children, allFolderPaths };
}

function renderFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".json")) {
    return <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />;
  }
  if (lower.endsWith(".png") || lower.endsWith(".tga") || lower.endsWith(".jpg")) {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-400/90" />;
  }
  if (lower.endsWith(".lang") || lower.endsWith(".txt")) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
  }
  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />;
}

export function FileTree({ title, paths, selectedPath, onSelectFile }: FileTreeProps) {
  const { nodes, allFolderPaths } = useMemo(() => buildTree(paths), [paths]);
  // Track collapsed folders so newly created folders start expanded by default (VS Code-friendly)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  function toggleFolder(folderPath: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  }

  const allCollapsed =
    allFolderPaths.length > 0 && allFolderPaths.every((folderPath) => collapsed.has(folderPath));

  function toggleAll() {
    if (allCollapsed) {
      setCollapsed(new Set());
    } else {
      setCollapsed(new Set(allFolderPaths));
    }
  }

  function renderNode(node: TreeNode, depth: number) {
    const paddingLeft = 8 + depth * 14;

    if (node.kind === "folder") {
      const isOpen = !collapsed.has(node.path);
      return (
        <li key={node.path}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft }}
            className="group flex w-full items-center gap-1 rounded py-1 pr-2 text-left text-xs text-zinc-300 hover:bg-zinc-800/80"
          >
            {isOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            )}
            {isOpen ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-500/70" />
            )}
            <span className="truncate font-medium">{node.name}</span>
          </button>

          {isOpen && (
            <ul className="relative">
              <span
                aria-hidden="true"
                style={{ left: paddingLeft + 6 }}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-zinc-800/80"
              />
              {node.children.map((child) => renderNode(child, depth + 1))}
            </ul>
          )}
        </li>
      );
    }

    const isSelected = selectedPath === node.path;
    return (
      <li key={node.path}>
        <button
          type="button"
          onClick={() => onSelectFile(node.path)}
          style={{ paddingLeft: paddingLeft + 16 }}
          className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs ${
            isSelected ? "bg-emerald-600/20 text-emerald-300" : "text-zinc-300 hover:bg-zinc-800/80"
          }`}
        >
          {renderFileIcon(node.name)}
          <span className="truncate">{node.name}</span>
        </button>
      </li>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 py-2 text-xs font-semibold text-zinc-400">
        <span className="flex items-center gap-1.5">
          <FolderOpen className="h-3.5 w-3.5" />
          {title} ({paths.length})
        </span>
        <button
          type="button"
          onClick={toggleAll}
          title={allCollapsed ? "展开全部文件夹" : "折叠全部文件夹"}
          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          {allCollapsed ? (
            <ChevronsUpDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronsDownUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <ul className="flex-1 overflow-y-auto px-1.5 pb-3 select-none">
        {nodes.map((node) => renderNode(node, 0))}
      </ul>
    </div>
  );
}
