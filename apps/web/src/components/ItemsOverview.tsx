import { type ItemMenuCategory, VirtualFileSystem, listRegisteredItems } from "@mc-studio/bedrock";
import { AlertTriangle, PackageOpen, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { ItemArt } from "./ItemArt.js";
import { ItemWorkshop } from "./ItemWorkshop.js";

interface ItemsOverviewProps {
  onOpenItem: (path: string, mode: "gui" | "code") => void;
  onCreateNew: () => void;
}

const CATEGORY_LABELS: Record<ItemMenuCategory, string> = {
  equipment: "装备",
  items: "物品",
  nature: "自然",
  construction: "建筑",
  none: "隐藏",
};

const filters = [
  { id: "all", label: "全部" },
  ...Object.entries(CATEGORY_LABELS).map(([id, label]) => ({ id, label })),
];

export function ItemsOverview({ onOpenItem, onCreateNew }: ItemsOverviewProps) {
  const snapshot = useProjectStore((state) => state.snapshot);
  const [search, setSearch] = useState("");
  const [tool, setTool] = useState<"batch" | "gear" | "templates" | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("all");

  const items = useMemo(() => {
    const vfs = VirtualFileSystem.fromSnapshot(snapshot);
    return listRegisteredItems(vfs);
  }, [snapshot]);

  const filteredItems = items.filter((item) => {
    if (categoryFilter !== "all" && item.menuCategory !== categoryFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.identifier.toLowerCase().includes(q) ||
      item.displayNameZh.toLowerCase().includes(q) ||
      item.displayNameEn.toLowerCase().includes(q) ||
      item.path.toLowerCase().includes(q)
    );
  });

  return (
    <div className="page @container">
      {tool && (
        <ItemWorkshop
          mode={tool}
          items={items}
          onClose={() => setTool(null)}
          onOpen={(p) => onOpenItem(p, "gui")}
        />
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">物品库</h1>
        <span className="chip">{items.length} 件物品</span>
        <div className="order-last flex w-full flex-wrap gap-1 @3xl:order-none @3xl:ml-auto @3xl:w-auto">
          <button
            type="button"
            className="action ghost-outline"
            onClick={() => setTool("templates")}
          >
            个人模板
          </button>
          <button type="button" className="action ghost-outline" onClick={() => setTool("gear")}>
            套装生成
          </button>
          <button
            type="button"
            className="action ghost-outline"
            disabled={!items.length}
            onClick={() => setTool("batch")}
          >
            批量修改
          </button>
        </div>
        <button className="action primary ml-auto @3xl:ml-0" type="button" onClick={onCreateNew}>
          <Plus size={17} />
          新建物品
        </button>
      </div>
      <div className="my-4 flex items-center gap-2 sm:my-6">
        <div className="hidden gap-1 rounded-xl border border-ink/8 bg-ink/[0.03] p-1 @2xl:flex">
          {filters.map((c) => (
            <button
              key={c.id}
              type="button"
              className="action min-h-8 px-3"
              aria-pressed={categoryFilter === c.id}
              onClick={() => setCategoryFilter(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 @2xl:ml-auto @2xl:max-w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400"
            size={16}
          />
          <input
            type="search"
            aria-label="搜索物品"
            placeholder="搜索名称或 ID"
            className="control w-full bg-zinc-900 pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="物品分类"
          className="control bg-zinc-900 @2xl:hidden"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          {filters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-ink/10 border-dashed bg-ink/[0.015] px-4 py-20 text-center text-zinc-400">
          <PackageOpen size={36} className="text-zinc-500" />
          {items.length === 0
            ? "还没有物品，点击「新建物品」选择模板。"
            : "没有匹配的物品，试试其他分类或关键词。"}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @xl:gap-4 @4xl:grid-cols-4">
          {filteredItems.map((item) => {
            const name = item.displayNameZh || item.displayNameEn || item.identifier;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onOpenItem(item.path, item.parseError ? "code" : "gui")}
                title={item.parseError || name}
                className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-ink/8 bg-zinc-900/70 text-left shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)] transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400/45 hover:shadow-[0_18px_36px_-20px_rgba(16,185,129,0.4)]"
              >
                <ItemArt item={item} />
                <span className="block w-full p-3 sm:p-4">
                  <span className="flex items-center gap-2">
                    <strong className="truncate font-semibold transition-colors group-hover:text-emerald-200 sm:text-base">
                      {name}
                    </strong>
                    <span className="chip ml-auto hidden shrink-0 @xl:inline-flex">
                      {CATEGORY_LABELS[item.menuCategory]}
                    </span>
                  </span>
                  <code className="mt-1 block truncate text-xs text-zinc-500">
                    {item.identifier}
                  </code>
                  {item.parseError && (
                    <span className="mt-1 flex items-center gap-1 text-xs text-red-300">
                      <AlertTriangle size={14} />
                      修复 JSON
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
