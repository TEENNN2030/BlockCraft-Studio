import {
  type ItemPreset,
  type RegisteredItemSummary,
  VirtualFileSystem,
  batchItems,
  copyItem,
  createGear,
  fromPreset,
  gearParts,
  itemPreset,
} from "@mc-studio/bedrock";
import { type FormEvent, useState } from "react";
import { useProjectStore } from "../store/projectStore.js";
import { ItemChoices } from "./ItemRules.js";
import { Panel } from "./Panel.js";
import { type ChangePlan, ResourcePreview } from "./ResourcePreview.js";
const titles = {
  copy: "复制物品",
  save: "保存为个人模板",
  templates: "个人模板",
  gear: "套装生成器",
  batch: "批量修改",
};
type Props = {
  mode: keyof typeof titles;
  items: RegisteredItemSummary[];
  selected?: RegisteredItemSummary;
  onClose: () => void;
  onOpen: (path: string) => void;
};
function suggest(items: RegisteredItemSummary[], id: string) {
  const base = (id.split(":")[1] || "item").replace(/[^a-z0-9_]/g, "_").slice(0, 52) + "_copy";
  let value = base,
    n = 2;
  while (
    items.some(
      (i) => i.identifier.endsWith(":" + value) || i.path === "BP/items/" + value + ".json",
    )
  )
    value = base + n++;
  return value;
}
export function ItemWorkshop({ mode, items, selected, onClose, onOpen }: Props) {
  const [plan, setPlan] = useState<ChangePlan>();
  const { user, namespace, snapshot } = useProjectStore();
  const storage = "studio-item-templates:" + (user?.id ?? "guest");
  const [templates, setTemplates] = useState<ItemPreset[]>(() =>
    JSON.parse(localStorage.getItem(storage) ?? "[]"),
  );
  const [preset, setPreset] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const [parts, setParts] = useState(gearParts.map((p) => p.id));
  const visible = items.filter(
    (i) =>
      !i.parseError &&
      [i.displayNameZh, i.displayNameEn, i.identifier]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const gear = mode === "gear";
  const template = templates[preset];
  const sourceId =
    selected?.identifier ?? template?.definition["minecraft:item"].description.identifier ?? "";
  function store(next: ItemPreset[]) {
    localStorage.setItem(storage, JSON.stringify(next));
    setTemplates(next);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (name: string) => String(data.get(name) ?? "").trim();
    const number = (key: string) => (get(key) ? Number(get(key)) : undefined);
    const vfs = VirtualFileSystem.fromSnapshot(snapshot);
    const id = get("id"),
      name = get("name"),
      en = get("en");
    try {
      let target = "";
      if (mode === "save" && selected) {
        if (!name || templates.some((t) => t.name === name))
          throw new Error("请填写唯一的模板名称。");
        store([...templates, itemPreset(vfs, selected.path, name)]);
        onClose();
        return;
      }
      if (mode === "batch") {
        if (!checked.length) throw new Error("请先选择物品。");
        if (!["damage", "durability", "rarity", "namespace", "from", "to"].some((k) => get(k)))
          throw new Error("请至少填写一项修改。");
        const impact = batchItems(
          vfs,
          items.filter((i) => checked.includes(i.path)),
          {
            damage: number("damage"),
            durability: number("durability"),
            rarity: get("rarity"),
            namespace: get("namespace"),
            from: get("from"),
            to: get("to"),
          },
        );
        setPlan({ title: "批量修改影响预览", base: snapshot, result: vfs.toSnapshot(), impact });
        return;
      } else if (gear) {
        createGear(vfs, namespace, {
          name,
          prefix: id,
          parts,
          material: get("material"),
          damage: Number(get("damage")),
          durability: Number(get("durability")),
          speed: Number(get("speed")),
          recipes: data.has("recipes"),
        });
      } else if (mode === "copy" && selected) {
        target = copyItem(
          vfs,
          selected,
          namespace,
          id,
          name || id,
          en,
          data.has("texture"),
          data.has("recipes"),
        );
      } else if (template) {
        target = fromPreset(vfs, template, namespace, id, name || id, en || undefined).itemPath;
      } else return;
      setPlan({
        title: `${titles[mode]} · 变更预览`,
        base: snapshot,
        result: vfs.toSnapshot(),
        selectedPath: target || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  return (
    <Panel
      title={titles[mode]}
      layout={mode === "batch" || gear ? "picker" : "confirm"}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {mode === "templates" &&
            (template ? (
              <div className="flex gap-2">
                <select
                  className="control flex-1"
                  aria-label="选择模板"
                  value={preset}
                  onChange={(e) => setPreset(Number(e.target.value))}
                >
                  {templates.map((t, i) => (
                    <option key={t.name} value={i}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="action danger"
                  onClick={() => {
                    if (window.confirm("删除模板「" + template.name + "」？")) {
                      store(templates.filter((t) => t !== template));
                      setPreset(0);
                    }
                  }}
                >
                  删除模板
                </button>
              </div>
            ) : (
              <p>在物品的「物品操作」中选择「保存为个人模板」，即可在这里复用组件。</p>
            ))}
          {(mode === "save" || mode === "templates") && (
            <p className="text-xs leading-relaxed text-zinc-400">
              模板仅保存在本浏览器的{user ? "当前账号" : "游客空间"}
              ，复用物品定义和组件。新物品使用独立名称和占位贴图，外部资源需在目标项目中存在。
            </p>
          )}
          {mode === "save" && (
            <label className="grid gap-2">
              模板名称
              <input
                name="name"
                required
                className="control"
                defaultValue={selected?.displayNameZh || selected?.identifier}
              />
            </label>
          )}
          {(gear || mode === "copy" || (mode === "templates" && template)) && (
            <div key={template?.name} className="grid gap-3">
              <label className="grid gap-1">
                {gear ? "套装 ID 前缀" : "新物品 ID"}
                <div className="flex items-center gap-1">
                  <code className="text-xs">{namespace}:</code>
                  <input
                    required
                    pattern="[a-z][a-z0-9_]*"
                    maxLength={gear ? 53 : 64}
                    name="id"
                    className="control flex-1"
                    defaultValue={gear ? "ruby" : suggest(items, sourceId)}
                  />
                </div>
              </label>
              <label className="grid gap-1">
                {gear ? "套装名称" : "中文显示名"}
                <input
                  required
                  name="name"
                  className="control"
                  defaultValue={
                    gear
                      ? "红宝石"
                      : selected
                        ? (selected.displayNameZh || selected.identifier) + " 副本"
                        : template?.name
                  }
                />
              </label>
              {!gear && (
                <label className="grid gap-1">
                  英文显示名（选填）
                  <input
                    name="en"
                    className="control"
                    defaultValue={selected?.displayNameEn ? selected.displayNameEn + " Copy" : ""}
                  />
                </label>
              )}
            </div>
          )}
          {mode === "copy" && (
            <>
              <label className="block">
                <input
                  type="checkbox"
                  name="texture"
                  disabled={!selected?.iconBase64}
                  defaultChecked={!!selected?.iconBase64}
                />{" "}
                复制主贴图到独立文件
              </label>
              <label className="block">
                <input type="checkbox" name="recipes" /> 复制以此物品为产物的配方
              </label>
              <p className="text-xs leading-relaxed text-zinc-400">
                支持可视化编辑的有序、无序和熔炼配方。复制后材料不变，同一组材料可能匹配多个产物，请按需调整。
              </p>
            </>
          )}
          {gear && (
            <>
              <ItemChoices />
              <label className="grid gap-1">
                制作与修复材料
                <input
                  required
                  name="material"
                  list="ids-item"
                  defaultValue="minecraft:diamond"
                  className="control"
                />
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {gearParts.map((part) => (
                  <button
                    key={part.id}
                    type="button"
                    className="action ghost-outline"
                    aria-pressed={parts.includes(part.id)}
                    onClick={() =>
                      setParts(
                        parts.includes(part.id)
                          ? parts.filter((id) => id !== part.id)
                          : [...parts, part.id],
                      )
                    }
                  >
                    {parts.includes(part.id) ? "✓ " : ""}
                    {part.name}
                  </button>
                ))}
              </div>
              <label className="block">
                <input name="recipes" type="checkbox" defaultChecked /> 生成 {parts.length}{" "}
                份工作台配方
              </label>
              <p className="text-xs text-zinc-400">
                装备使用占位图，修复一次恢复约 25% 耐久。请选用实际存在的材料。
              </p>
            </>
          )}
          {mode === "batch" && (
            <>
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  className="control flex-1"
                  placeholder="搜索名称或 ID"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button
                  type="button"
                  className="action"
                  onClick={() =>
                    setChecked([...new Set([...checked, ...visible.map((i) => i.path)])])
                  }
                >
                  全选结果
                </button>
                <button type="button" className="action" onClick={() => setChecked([])}>
                  清空
                </button>
              </div>
              <div className="grid max-h-44 gap-1 overflow-y-auto rounded-lg border border-ink/10 p-2 sm:grid-cols-2">
                {visible.map((i) => (
                  <label className="flex min-w-0 items-center gap-2 p-1" key={i.path}>
                    <input
                      type="checkbox"
                      checked={checked.includes(i.path)}
                      onChange={(e) =>
                        setChecked(
                          e.target.checked
                            ? [...checked, i.path]
                            : checked.filter((p) => p !== i.path),
                        )
                      }
                    />
                    <span className="truncate">
                      {i.displayNameZh}
                      <code className="block truncate text-xs text-zinc-400">{i.identifier}</code>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-zinc-400">
                已选 {checked.length} 件，留空的属性保持不变。设置耐久时最大堆叠数将设为 1。
              </p>
            </>
          )}
          {(gear || mode === "batch") && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="grid gap-1">
                攻击力
                <input
                  name="damage"
                  className="control"
                  type="number"
                  min="0"
                  max="32767"
                  required={gear}
                  defaultValue={gear ? 8 : ""}
                />
              </label>
              <label className="grid gap-1">
                耐久度
                <input
                  name="durability"
                  className="control"
                  type="number"
                  min="1"
                  max="100000"
                  required={gear}
                  defaultValue={gear ? 1200 : ""}
                />
              </label>
              {gear ? (
                <label className="grid gap-1">
                  挖掘速度
                  <input
                    name="speed"
                    className="control"
                    type="number"
                    min="0"
                    step="any"
                    required
                    defaultValue="8"
                  />
                </label>
              ) : (
                <>
                  <label className="grid gap-1">
                    稀有度
                    <select className="control" name="rarity">
                      <option value="">保持原样</option>
                      <option value="common">普通</option>
                      <option value="uncommon">罕见</option>
                      <option value="rare">稀有</option>
                      <option value="epic">史诗</option>
                    </select>
                  </label>
                  <label className="grid gap-1">
                    原中文名前缀
                    <input className="control" name="from" placeholder="留空直接添加" />
                  </label>
                  <label className="grid gap-1">
                    新中文名前缀
                    <input className="control" name="to" />
                  </label>
                  <label className="grid gap-1">
                    新命名空间
                    <input className="control" name="namespace" placeholder={namespace} />
                  </label>
                  <p className="col-span-full text-xs leading-relaxed text-zinc-400">
                    命名空间仅更改所选物品 ID，并同步物品、配方里的完整 ID
                    引用及标准语言键。脚本和其他文件请手动调整。
                  </p>
                </>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-ink/10 p-3">
          {error && (
            <p role="alert" className="mb-2 break-all text-red-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="action" onClick={onClose}>
              取消
            </button>
            <button
              disabled={
                gear
                  ? !parts.length
                  : mode === "batch"
                    ? !checked.length
                    : mode === "templates" && !template
              }
              className="action primary"
              type="submit"
            >
              {gear
                ? "生成 " + parts.length + " 件装备"
                : mode === "batch"
                  ? `预览修改 ${checked.length} 件`
                  : mode === "save"
                    ? "保存模板"
                    : "创建并编辑"}
            </button>
          </div>
        </div>
      </form>
      {plan && (
        <ResourcePreview
          plan={plan}
          cancel={() => setPlan(undefined)}
          done={() => {
            onClose();
            if (plan.selectedPath) onOpen(plan.selectedPath);
          }}
        />
      )}
    </Panel>
  );
}
