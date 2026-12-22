import {
  PLACEHOLDER_PNG_BASE64,
  type Recipe,
  VirtualFileSystem,
  emptyRecipe,
  listRegisteredItems,
  recipeDocument,
  recipeItemId,
} from "@mc-studio/bedrock";
import {
  ArrowRight,
  Box,
  ChevronRight,
  Code2,
  Eraser,
  Flame,
  Gem,
  Grid3X3,
  Plus,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { guardDraft, useEditorDraft } from "../store/editorDraft.js";
import { useProjectStore } from "../store/projectStore.js";
import { BackupButton } from "./BackupButton.js";
import { Panel } from "./Panel.js";

export const types = {
  shaped: { label: "有序合成", icon: Grid3X3 },
  shapeless: { label: "无序合成", icon: Shuffle },
  furnace: { label: "熔炼", icon: Flame },
};
const stations: Record<string, string> = {
  furnace: "熔炉",
  blast_furnace: "高炉",
  smoker: "烟熏炉",
  campfire: "营火",
  soul_campfire: "灵魂营火",
};
const vanilla: Record<string, string> = {
  stick: "木棍",
  iron_ingot: "铁锭",
  gold_ingot: "金锭",
  diamond: "钻石",
  emerald: "绿宝石",
  netherite_ingot: "下界合金锭",
  coal: "煤炭",
  charcoal: "木炭",
  redstone: "红石粉",
  lapis_lazuli: "青金石",
  copper_ingot: "铜锭",
  quartz: "下界石英",
  oak_planks: "橡木木板",
  oak_log: "橡木原木",
  cobblestone: "圆石",
  stone: "石头",
  sand: "沙子",
  glass: "玻璃",
  raw_iron: "粗铁",
  raw_gold: "粗金",
  raw_copper: "粗铜",
  iron_ore: "铁矿石",
  gold_ore: "金矿石",
  string: "线",
  leather: "皮革",
  feather: "羽毛",
  flint: "燧石",
  paper: "纸",
  book: "书",
  bone: "骨头",
  apple: "苹果",
  wheat: "小麦",
  bread: "面包",
  sugar: "糖",
  egg: "鸡蛋",
  beef: "生牛肉",
  cooked_beef: "牛排",
  torch: "火把",
  chest: "箱子",
  furnace: "熔炉",
  crafting_table: "工作台",
  iron_sword: "铁剑",
  diamond_sword: "钻石剑",
};
interface Choice {
  id: string;
  name: string;
  image?: string;
  custom?: boolean;
}
const basic: Choice[] = Object.entries(vanilla).map(([id, name]) => ({
  id: "minecraft:" + id,
  name,
}));
const dragType = "application/x-mc-studio-item";
function icon(item: Choice) {
  if (item.image && item.image !== PLACEHOLDER_PNG_BASE64)
    return (
      <img
        draggable={false}
        className="size-7 shrink-0 object-contain [image-rendering:pixelated]"
        src={"data:image/png;base64," + item.image}
        alt=""
      />
    );
  return item.custom ? (
    <Box size={20} className="shrink-0 text-emerald-300" />
  ) : (
    <Gem size={17} className="shrink-0 text-sky-300" />
  );
}

interface Props {
  recovered?: Recipe;
  initial?: Recipe;
  path?: string;
  output?: string;
  onClose: () => void;
  onSaved: () => void;
}

export function RecipeEditor({ initial, recovered, path, output, onClose, onSaved }: Props) {
  const { namespace, snapshot, saveRecipe } = useProjectStore();
  const [recipe, setRecipe] = useState(
    () => recovered ?? initial ?? emptyRecipe(namespace, output),
  );
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(!!recovered);
  const draft = useMemo(
    () => (dirty ? { kind: "recipe" as const, recipe, path } : undefined),
    [dirty, recipe, path],
  );
  useEditorDraft(draft, () => setDirty(false), save);
  const [preview, setPreview] = useState(false);
  const choices = useMemo(() => {
    const project = listRegisteredItems(VirtualFileSystem.fromSnapshot(snapshot))
      .filter((i) => !i.parseError)
      .map((i) => ({
        id: i.identifier,
        name: i.displayNameZh || i.displayNameEn || i.identifier,
        image: i.iconBase64,
        custom: true,
      }));
    return [...project, ...basic];
  }, [snapshot]);
  const search = query.trim().toLowerCase();
  const visible = choices.filter(
    (i) => i.name.toLowerCase().includes(search) || i.id.toLowerCase().includes(search),
  );
  const { kind, slots, identifier } = recipe;
  const furnace = kind === "furnace";
  const limit = furnace ? 1 : 9;
  function change(patch: Partial<Recipe>) {
    setError("");
    setDirty(true);
    setRecipe({ ...recipe, ...patch });
  }
  function close() {
    guardDraft(onClose);
  }
  function save() {
    try {
      saveRecipe(recipe, path, !!output);
      onSaved();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }
  function place(index: number, id: string) {
    if (index === 9) {
      change({
        output: id,
        ...(identifier === namespace + ":" && id
          ? { identifier: namespace + ":" + id.split(":")[1] }
          : {}),
      });
    } else {
      const next = slots.slice();
      next[index] = id;
      change({ slots: next });
      setActive(!id ? index : index + 1 >= limit ? 9 : index + 1);
    }
  }
  function slot(index: number) {
    const result = index === 9;
    const id = result ? recipe.output : slots[index];
    const item = choices.find((i) => i.id === id);
    const label = result ? "产物" : furnace ? "原料" : "材料 " + (index + 1);
    return (
      <button
        type="button"
        key={index}
        aria-label={label + " " + (id || "空")}
        title={id || label}
        aria-pressed={active === index}
        className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border bg-zinc-900 shadow-inner hover:border-zinc-400 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-400/10 ${result ? "size-[clamp(3.5rem,16vw,5rem)] border-emerald-600/60" : "aspect-square w-full border-ink/12"}`}
        onClick={() => setActive(index)}
        onContextMenu={(e) => {
          e.preventDefault();
          place(index, "");
        }}
        draggable={!!id}
        onDragStart={(e) => {
          if (id) e.dataTransfer.setData(dragType, id);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(dragType)) {
            e.preventDefault();
            setActive(index);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const value = e.dataTransfer.getData(dragType);
          if (value) place(index, value);
        }}
      >
        {id ? (
          <>
            {item ? icon(item) : <Box size={18} />}
            <span className="max-w-full truncate px-1 text-[11px]">
              {item?.name ?? id.split(":").at(-1)}
            </span>
          </>
        ) : (
          <Plus size={16} className="text-zinc-500" />
        )}
      </button>
    );
  }
  const manual = search.includes(":") ? search : "minecraft:" + search;
  return (
    <Panel title={path ? "编辑配方" : "新建配方"} layout="editor" onClose={close}>
      <div className="grid min-h-0 flex-1 content-start overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(17rem,34%)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
        <div className="min-w-0 space-y-4 p-3 sm:p-5 md:overflow-y-auto">
          {path ? (
            <p className="break-all text-xs text-zinc-400">
              {types[kind].label} · {path}
            </p>
          ) : (
            <div className="flex gap-1 rounded-xl bg-zinc-950 p-1">
              {(Object.keys(types) as Recipe["kind"][]).map((k) => {
                const { icon: Icon, label } = types[k];
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    className="action flex-1 gap-1 px-1 text-xs sm:text-sm"
                    onClick={() => {
                      change({ kind: k, count: k === "furnace" ? 1 : recipe.count });
                      setActive(0);
                    }}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          <label className="grid gap-1.5 text-xs text-zinc-400">
            配方 ID
            <input
              aria-label="配方 ID"
              autoCapitalize="off"
              spellCheck={false}
              className="control w-full font-mono"
              value={identifier}
              onChange={(e) => change({ identifier: e.target.value.trim() })}
            />
          </label>
          <div className="space-y-4 rounded-xl border border-ink/8 bg-zinc-950/70 p-3 sm:p-5">
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
              <span>
                {furnace
                  ? "单个原料 → 单个产物"
                  : kind === "shaped"
                    ? "按摆放位置合成"
                    : "材料顺序不限"}
              </span>
              <button
                type="button"
                className="action min-h-8 px-1 text-xs"
                onClick={() => {
                  change({ slots: Array(9).fill("") });
                  setActive(0);
                }}
              >
                <Trash2 size={13} />
                清空材料
              </button>
            </div>
            <div className="flex items-center justify-center gap-2 sm:gap-6">
              <div className={furnace ? "w-20" : "grid w-full max-w-60 grid-cols-3 gap-1.5"}>
                {Array.from({ length: limit }, (_, i) => slot(i))}
              </div>
              {furnace ? (
                <Flame className="shrink-0 text-orange-400" />
              ) : (
                <ArrowRight className="shrink-0 text-zinc-500" size={20} />
              )}
              <div className="shrink-0">{slot(9)}</div>
            </div>
            <div className="flex items-center gap-2 border-t border-ink/8 pt-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-emerald-300">
                {active === 9 ? "产物" : "材料 " + (active + 1)} ·{" "}
                {(active === 9 ? recipe.output : slots[active]) || "请选择或拖入物品"}
              </span>
              <button
                type="button"
                className="action min-h-8 px-2 text-xs"
                onClick={() => place(active, "")}
              >
                <Eraser size={14} />
                清除此格
              </button>
            </div>
          </div>
          {furnace && (
            <div className="flex flex-wrap gap-1">
              {[...new Set([...Object.keys(stations), ...recipe.stations])].map((tag) => (
                <button
                  type="button"
                  key={tag}
                  aria-pressed={recipe.stations.includes(tag)}
                  className="action text-xs"
                  onClick={() =>
                    change({
                      stations: recipe.stations.includes(tag)
                        ? recipe.stations.filter((t) => t !== tag)
                        : [...recipe.stations, tag],
                    })
                  }
                >
                  {stations[tag] ?? tag}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <label className="grid min-w-0 flex-1 gap-1.5 text-xs text-zinc-400">
              产物 ID
              <input
                className="control w-full font-mono"
                autoCapitalize="off"
                placeholder="minecraft:torch"
                value={recipe.output}
                onFocus={() => setActive(9)}
                onChange={(e) => change({ output: e.target.value.trim() })}
              />
            </label>
            {!furnace && (
              <label className="grid w-20 gap-1.5 text-xs text-zinc-400">
                数量
                <input
                  className="control w-full"
                  type="number"
                  min={1}
                  max={64}
                  value={recipe.count || ""}
                  onChange={(e) => change({ count: Number(e.target.value) })}
                />
              </label>
            )}
          </div>
          <button
            className="action px-0 text-xs"
            type="button"
            aria-expanded={preview}
            onClick={() => setPreview(!preview)}
          >
            <Code2 size={16} />
            JSON 预览
            <ChevronRight size={14} className={preview ? "rotate-90" : ""} />
          </button>
          {preview && (
            <pre className="overflow-auto rounded-lg bg-zinc-950 p-3 text-xs text-emerald-200">
              {JSON.stringify(
                recipeDocument(
                  recipe,
                  path ? VirtualFileSystem.fromSnapshot(snapshot).readText(path) : undefined,
                ),
                null,
                2,
              )}
            </pre>
          )}
        </div>
        <div className="flex min-h-0 flex-col gap-3 border-ink/8 bg-zinc-950/30 p-4 max-md:border-t md:border-l">
          <h3 className="font-medium">
            物品选择{" "}
            <span className="ml-1 text-xs text-zinc-400">
              点击填入{active === 9 ? "产物" : "材料 " + (active + 1)}
            </span>
          </h3>
          <input
            type="search"
            aria-label="搜索或输入物品 ID"
            autoCapitalize="off"
            className="control w-full shrink-0"
            placeholder="搜索物品或输入完整 ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                const id = search.includes(":") ? manual : (visible[0]?.id ?? manual);
                if (recipeItemId.test(id)) place(active, id);
              }
            }}
          />
          {recipeItemId.test(manual) && !visible.some((i) => i.id === manual) && (
            <button
              type="button"
              className="flex items-center gap-2 break-all rounded-lg bg-emerald-400/10 p-2 text-left text-xs text-emerald-300"
              onClick={() => place(active, manual)}
            >
              <Plus size={14} className="shrink-0" />
              {manual}
            </button>
          )}
          <div className="min-h-0 space-y-1 md:overflow-y-auto">
            {visible.map((item, i) => (
              <div key={item.id}>
                {(i === 0 || !!visible[i - 1]?.custom !== !!item.custom) && (
                  <p className="py-2 text-xs text-zinc-500">
                    {item.custom ? "项目物品" : "常用原版材料"}
                  </p>
                )}
                <button
                  type="button"
                  className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-zinc-800"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(dragType, item.id)}
                  onClick={() => place(active, item.id)}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-zinc-800">
                    {icon(item)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.name}</span>
                    <code className="block truncate text-[11px] text-zinc-400">{item.id}</code>
                  </span>
                </button>
              </div>
            ))}
            {!visible.length && (
              <p className="text-xs text-zinc-400">没有匹配项，可直接输入命名空间和物品 ID。</p>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink/8 p-3">
        {error && (
          <p role="alert" className="mr-auto break-all text-sm text-red-300">
            {error}
          </p>
        )}
        {dirty && <BackupButton />}
        <button type="button" className="action" onClick={close}>
          取消
        </button>
        <button type="button" className="action primary" onClick={save}>
          保存配方
        </button>
      </div>
    </Panel>
  );
}
