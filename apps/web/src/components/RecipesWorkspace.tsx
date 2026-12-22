import { type Recipe, isRecipeFilePath, readRecipe } from "@mc-studio/bedrock";
import { ArrowRight, Code2, FileJson, Grid3X3, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import type { WorkspaceProps } from "../workspace.js";
import { RecipeEditor, types } from "./RecipeEditor.js";

export function RecipesWorkspace({ paths, section, navigate }: WorkspaceProps) {
  const { snapshot, selectedPath, selectFile, removeRecipe } = useProjectStore();
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const entries = useMemo(
    () =>
      paths.map((path) => {
        const file = snapshot.files[path];
        let recipe: Recipe | undefined;
        let error = "";
        try {
          recipe = readRecipe(file?.kind === "text" ? file.content : "");
        } catch (err) {
          error =
            err instanceof SyntaxError
              ? "JSON 格式错误，请在代码中修复。"
              : err instanceof Error
                ? err.message
                : "请使用 JSON 编辑。";
        }
        return { path, recipe, error };
      }),
    [snapshot, paths],
  );
  const editing =
    section === "edit" && isRecipeFilePath(selectedPath)
      ? entries.find((e) => e.path === selectedPath)
      : undefined;
  const visible = entries.filter(
    ({ path, recipe }) =>
      (!filter || recipe?.kind === filter) &&
      [path, recipe?.identifier, recipe?.output, ...(recipe?.slots ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function close() {
    navigate("recipes");
  }
  function code(path: string) {
    selectFile(path);
    navigate("files", "edit");
  }
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page">
        {editing && !editing.recipe && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-amber-400/10 p-3 text-amber-200">
            <span className="flex-1">{editing.error}</span>
            <button type="button" className="action" onClick={() => code(editing.path)}>
              <Code2 size={16} />
              返回 JSON
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold sm:text-2xl">合成配方</h1>
          <span className="text-xs text-zinc-400">{paths.length} 个</span>
          <button
            className="action primary ml-auto"
            type="button"
            onClick={() => navigate("recipes", "create")}
          >
            <Plus size={16} />
            新建配方
          </button>
        </div>
        <div className="my-5 flex gap-2">
          <input
            className="control min-w-0 flex-1 bg-zinc-900"
            type="search"
            aria-label="搜索配方"
            placeholder="搜索配方、材料或产物 ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="control bg-zinc-900"
            aria-label="配方类型"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">全部类型</option>
            {Object.entries(types).map(([id, type]) => (
              <option key={id} value={id}>
                {type.label}
              </option>
            ))}
          </select>
        </div>
        {!visible.length && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-ink/8 px-4 py-20 text-center text-zinc-400">
            <Grid3X3 size={36} />
            {paths.length ? "没有匹配的配方。" : "新建第一份配方，让物品可以通过工作台或熔炉获得。"}
          </div>
        )}
        <div className="grid gap-3 xl:grid-cols-2">
          {visible.map(({ path, recipe, error }) => {
            const Icon = recipe ? types[recipe.kind].icon : FileJson;
            return (
              <div
                key={path}
                className="min-w-0 rounded-xl border border-ink/8 bg-zinc-900 hover:border-ink/20"
              >
                <button
                  type="button"
                  className="block w-full space-y-3 p-4 text-left"
                  onClick={() => {
                    if (!recipe) return code(path);
                    selectFile(path);
                    navigate("recipes", "edit");
                  }}
                >
                  <span className="flex items-center gap-2 text-xs text-emerald-300">
                    <Icon size={16} />
                    {recipe ? types[recipe.kind].label : "JSON 编辑"}
                  </span>
                  <strong className="block truncate font-medium">
                    {recipe?.identifier ?? path}
                  </strong>
                  {recipe ? (
                    <span className="flex items-center gap-3 text-xs">
                      <span className="grid size-14 shrink-0 grid-cols-3 grid-rows-3 gap-1 rounded-lg bg-zinc-950 p-1.5">
                        {recipe.slots.map((id, i) => (
                          <span
                            key={i}
                            title={id}
                            className={`rounded-[2px] ${id ? "bg-emerald-400/80" : "bg-zinc-800"}`}
                          />
                        ))}
                      </span>
                      <ArrowRight size={16} className="shrink-0 text-zinc-500" />
                      <span className="truncate">
                        {recipe.output} × {recipe.count}
                      </span>
                    </span>
                  ) : (
                    <span className="block text-xs text-amber-300">{error}</span>
                  )}
                </button>
                <div className="flex items-center gap-1 border-t border-ink/8 px-3 py-1">
                  <code className="mr-auto truncate text-xs text-zinc-400" title={path}>
                    {path}
                  </code>
                  <button
                    type="button"
                    className="action px-2 text-xs"
                    onClick={() => {
                      selectFile(path);
                      navigate("references", "edit");
                    }}
                  >
                    引用
                  </button>
                  <button type="button" className="action px-2 text-xs" onClick={() => code(path)}>
                    <Code2 size={15} />
                    JSON
                  </button>
                  <button
                    type="button"
                    aria-label={"删除配方 " + path}
                    className="action danger px-2"
                    onClick={() => {
                      if (window.confirm("确定删除配方 " + path + " 吗？")) removeRecipe(path);
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {(section === "create" || editing?.recipe) && (
        <RecipeEditor
          key={editing?.path ?? "new"}
          path={editing?.path}
          initial={editing?.recipe}
          onClose={close}
          onSaved={() => {
            setQuery("");
            setFilter("");
            close();
          }}
        />
      )}
    </div>
  );
}
