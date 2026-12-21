import { TARGET_BEDROCK_VERSION, VirtualFileSystem, listRegisteredItems } from "@mc-studio/bedrock";
import { ArrowRight, ChevronRight, FolderOpen, FolderPlus, History, Plus } from "lucide-react";
import { useMemo } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { type Navigate, modules } from "../workspace.js";
import { ItemArt } from "./ItemArt.js";

// Decorative isometric blocks for the project cover.
function ProjectCover() {
  const colors = {
    grass: ["#86e2a2", "#309774", "#1b675b"],
    rock: ["#58827b", "#254b4e", "#1a393f"],
    trunk: ["#bf9563", "#926643", "#674935"],
    leaf: ["#63dcb0", "#29ae80", "#187560"],
    crown: ["#a0f1ac", "#58c989", "#268567"],
    crystal: ["#abf6ff", "#46d4cd", "#27a9b7"],
  };
  function block(x: number, y: number, material: keyof typeof colors) {
    const [top, left, right] = colors[material];
    return (
      <g key={x + "," + y + material} transform={`translate(${x} ${y})`}>
        <path d="M0 0 20 10 0 20 -20 10Z" fill={top} />
        <path d="M-20 10 0 20V43L-20 33Z" fill={left} />
        <path d="M20 10 0 20V43L20 33Z" fill={right} />
      </g>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 240"
      className="pointer-events-none absolute right-[-3rem] bottom-[-1rem] w-52 opacity-60 sm:right-2 sm:bottom-[-2.5rem] sm:w-80 sm:opacity-100 lg:right-8 lg:w-96"
    >
      <g fill="#adffe2">
        <path d="M40 62h3v12h-3zM35 67h13v3H35zM287 27h3v12h-3zM282 32h13v3h-13z" />
        <path d="M111 32h4v4h-4zM315 77h5v5h-5zM78 101h4v4h-4zM271 173h4v4h-4z" />
      </g>
      {block(48, 140, "grass")}
      {block(305, 112, "crystal")}
      {[-2, -1, 0, 1, 2].flatMap((i) =>
        [-2, -1, 0, 1, 2].map((j) => {
          if (Math.abs(i) + Math.abs(j) > 3) return null;
          const x = 170 + (i - j) * 20,
            y = 130 + (i + j) * 10;
          return (
            <g key={i + "," + j}>
              {block(x, y + 23, "rock")}
              {block(x, y, "grass")}
            </g>
          );
        }),
      )}
      {block(140, 103, "trunk")}
      {block(140, 80, "trunk")}
      {block(140, 42, "leaf")}
      {block(120, 52, "leaf")}
      {block(160, 52, "leaf")}
      {block(140, 62, "leaf")}
      {block(140, 29, "crown")}
      {block(230, 104, "rock")}
      {block(210, 114, "crystal")}
      {block(230, 81, "crystal")}
    </svg>
  );
}

interface OverviewProps {
  paths: string[];
  navigate: Navigate;
  onProjects: () => void;
  onNew: () => void;
  onResume: () => void;
}

export function ProjectOverview({ paths, navigate, onProjects, onNew, onResume }: OverviewProps) {
  const { projectName, namespace, snapshot, selectFile, selectedPath } = useProjectStore();
  const icon = snapshot.files["RP/pack_icon.png"] ?? snapshot.files["BP/pack_icon.png"];
  const items = useMemo(
    () => listRegisteredItems(VirtualFileSystem.fromSnapshot(snapshot)).slice(0, 4),
    [snapshot],
  );
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onProjects} className="action border border-zinc-800">
            <FolderOpen size={17} />
            项目管理
          </button>
          <button type="button" onClick={onNew} className="action border border-zinc-800">
            <FolderPlus size={17} />
            新建项目
          </button>
          {selectedPath && (
            <button
              type="button"
              title={selectedPath}
              onClick={onResume}
              className="action min-w-0 max-w-full text-emerald-300 sm:ml-auto"
            >
              <History size={16} />
              继续编辑
              <span className="max-w-36 truncate text-xs text-zinc-400">
                {selectedPath.split("/").pop()}
              </span>
            </button>
          )}
        </div>
        <section className="relative isolate overflow-hidden rounded-2xl border border-emerald-400/20 bg-linear-to-br from-[#183b32] via-[#132c2b] to-[#171c23] p-5 sm:p-8">
          <div className="absolute inset-0 bg-[radial-gradient(#90d8c51c_1px,transparent_1px)] bg-size-[16px_16px]" />
          <ProjectCover />
          <div className="relative w-2/3 sm:w-[57%]">
            <div className="flex items-center gap-2 text-xs font-medium tracking-widest text-emerald-200">
              {icon?.kind === "binary" && (
                <img
                  className="size-10 rounded-lg object-contain [image-rendering:pixelated]"
                  src={"data:image/png;base64," + icon.base64}
                  alt="包图标"
                />
              )}
              项目概览
            </div>
            <h1
              className="mt-2 truncate text-2xl font-semibold tracking-tight sm:text-3xl"
              title={projectName}
            >
              {projectName}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-zinc-300">
              <code className="truncate">{namespace}</code>
              <span>Bedrock {TARGET_BEDROCK_VERSION}</span>
            </div>
            <button
              type="button"
              className="action primary mt-5"
              onClick={() => navigate("items", "create")}
            >
              <Plus size={18} />
              新建物品
            </button>
          </div>
        </section>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modules.map(({ id, label, icon: Icon, matches }) => (
            <button
              key={id}
              type="button"
              className="surface flex items-center gap-3 p-3 text-left transition hover:border-zinc-600 sm:p-4"
              onClick={() => navigate(id)}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-zinc-800 text-emerald-300">
                <Icon size={20} />
              </span>
              <span className="font-medium">{label}</span>
              <span className="ml-auto tabular-nums text-zinc-400">
                {paths.filter(matches).length}
              </span>
              <ChevronRight size={16} className="text-zinc-500" />
            </button>
          ))}
        </div>
        {items.length > 0 && (
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">物品预览</h2>
              <button
                type="button"
                className="action text-emerald-300"
                onClick={() => navigate("items")}
              >
                进入物品库
                <ArrowRight size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {items.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  className="min-w-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition hover:border-emerald-500"
                  onClick={() => {
                    selectFile(item.path);
                    navigate("items", item.parseError ? "code" : "edit");
                  }}
                >
                  <ItemArt item={item} />
                  <span className="block truncate p-3 font-medium">
                    {item.displayNameZh || item.displayNameEn || item.identifier}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
