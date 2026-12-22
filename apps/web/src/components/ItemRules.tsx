import { useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  VirtualFileSystem,
  listRegisteredItems,
  type ComponentFieldSpec,
} from "@mc-studio/bedrock";
import { useProjectStore } from "../store/projectStore.js";

const examples = {
  block: {
    stone: "石头",
    cobblestone: "圆石",
    iron_ore: "铁矿石",
    gold_ore: "金矿石",
    coal_ore: "煤矿石",
    diamond_ore: "钻石矿石",
    obsidian: "黑曜石",
    deepslate: "深板岩",
    oak_log: "橡木原木",
    dirt: "泥土",
    sand: "沙子",
    gravel: "沙砾",
    grass_block: "草方块",
    water: "水",
  },
  entity: {
    arrow: "箭",
    snowball: "雪球",
    egg: "鸡蛋",
    ender_pearl: "末影珍珠",
    pig: "猪",
    cow: "牛",
    sheep: "羊",
    zombie: "僵尸",
  },
  item: {
    iron_ingot: "铁锭",
    gold_ingot: "金锭",
    diamond: "钻石",
    emerald: "绿宝石",
    netherite_ingot: "下界合金锭",
    leather: "皮革",
    stick: "木棍",
    arrow: "箭",
    snowball: "雪球",
    egg: "鸡蛋",
    cobblestone: "圆石",
    oak_planks: "橡木木板",
  },
};
export function ItemChoices() {
  const snapshot = useProjectStore((s) => s.snapshot);
  return useMemo(() => {
    const vfs = VirtualFileSystem.fromSnapshot(snapshot);
    const choices: Record<keyof typeof examples, Map<string, string>> = {
      block: new Map(),
      item: new Map(),
      entity: new Map(),
    };
    for (const kind of ["block", "entity", "item"] as const)
      for (const [key, name] of Object.entries(examples[kind]))
        choices[kind].set("minecraft:" + key, name);
    for (const item of listRegisteredItems(vfs))
      if (!item.parseError)
        choices.item.set(item.identifier, item.displayNameZh || item.displayNameEn || "项目物品");
    for (const path of vfs.listFiles("BP/")) {
      const kind = path.startsWith("BP/blocks/")
        ? "block"
        : path.startsWith("BP/entities/")
          ? "entity"
          : null;
      if (!kind || !path.endsWith(".json")) continue;
      try {
        const id =
          vfs.readJson<Record<string, { description?: { identifier?: string } }>>(path)?.[
            "minecraft:" + kind
          ]?.description?.identifier;
        if (id) choices[kind].set(id, "项目内容");
      } catch {
        continue;
      }
    }
    return (
      <>
        {Object.entries(choices).map(([kind, map]) => (
          <datalist key={kind} id={"ids-" + kind}>
            {Array.from(map, ([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </datalist>
        ))}
      </>
    );
  }, [snapshot]);
}
type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const initial: Record<string, unknown> = {
  destroy_speeds: { block: "minecraft:stone", speed: 8 },
  repair_items: { items: ["minecraft:iron_ingot"], repair_amount: 100 },
  ammunition: {
    item: "minecraft:arrow",
    search_inventory: true,
    use_offhand: true,
    use_in_creative: true,
  },
  use_on: "minecraft:stone",
  dispense_on: "minecraft:stone",
};
function idInput(value: unknown, set: (s: string) => void, kind: string, label: string) {
  return (
    <input
      aria-label={label}
      className="control w-full flex-1"
      list={"ids-" + kind}
      value={String(value ?? "")}
      placeholder="输入或选择 ID"
      onChange={(e) => set(e.target.value)}
    />
  );
}
function BlockChoice({
  value,
  set,
  allowTag,
}: { value: unknown; set: (v: unknown) => void; allowTag: boolean }) {
  const descriptor = object(value) ? value : {};
  if (allowTag && typeof descriptor.tags === "string") {
    const tag = descriptor.tags.match(/^(?:q|query)\.any_tag\('([^']*)'\)$/);
    return (
      <div className="flex gap-1">
        <button type="button" className="action" onClick={() => set("minecraft:stone")}>
          改用方块
        </button>
        <input
          aria-label={tag ? "方块标签" : "标签表达式"}
          className="control flex-1"
          value={tag ? tag[1] : descriptor.tags}
          onChange={(e) =>
            set({
              ...descriptor,
              tags: tag ? "q.any_tag('" + e.target.value.replace(/'/g, "") + "')" : e.target.value,
            })
          }
        />
      </div>
    );
  }
  return (
    <div className="flex gap-1">
      {idInput(
        object(value) ? value.name : value,
        (name) => set(object(value) ? { ...value, name } : name),
        "block",
        "方块 ID",
      )}
      {allowTag && (
        <button
          type="button"
          className="action"
          onClick={() => set({ tags: "q.any_tag('stone')" })}
        >
          改用标签
        </button>
      )}
    </div>
  );
}

export function ItemRules({
  field,
  value,
  change,
  namespace,
}: { field: ComponentFieldSpec; value: unknown; change: (v: unknown) => void; namespace: string }) {
  const key = field.key;
  if (field.type === "interaction")
    return (
      <div className="flex gap-2">
        <select
          className="control"
          aria-label="显示方式"
          value={typeof value === "string" ? "text" : String(value)}
          onChange={(e) => change(e.target.value === "text" ? "使用" : e.target.value === "true")}
        >
          <option value="true">默认</option>
          <option value="false">隐藏</option>
          <option value="text">自定义</option>
        </select>
        {typeof value === "string" && (
          <input
            aria-label="按钮文字"
            className="control flex-1"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </div>
    );
  if (field.type === "entity") return idInput(value, change, "entity", field.label);
  if (field.type === "block") return <BlockChoice value={value} set={change} allowTag={false} />;
  const rows: unknown[] = Array.isArray(value) ? value : [];
  const add = () =>
    change([...rows, key === "tags" ? namespace + ":material" : structuredClone(initial[key])]);
  return (
    <div className="grid gap-2">
      {rows.map((entry, index) => {
        const row = object(entry) ? entry : {};
        const replace = (v: unknown) => change(rows.map((old, i) => (i === index ? v : old)));
        const patch = (v: Row) => replace({ ...row, ...v });
        const amount = (prop: string, label: string) => (
          <label className="flex items-center justify-between gap-2 text-xs">
            {label}
            <input
              className="control w-32"
              type={typeof row[prop] === "string" ? "text" : "number"}
              min={0}
              step="any"
              value={String(row[prop] ?? "")}
              onFocus={(e) => e.target.select()}
              onChange={(e) =>
                patch({
                  [prop]:
                    e.target.type === "text" ? e.target.value : Math.max(0, Number(e.target.value)),
                })
              }
            />
          </label>
        );
        const items = Array.isArray(row.items) ? row.items : [row.items];
        return (
          <div key={index} className="flex min-w-0 items-start gap-1 rounded-lg bg-ink/[0.035] p-2">
            <div className="grid min-w-0 flex-1 gap-2">
              {key === "destroy_speeds" ? (
                <>
                  <BlockChoice value={row.block} set={(block) => patch({ block })} allowTag />
                  {amount("speed", "挖掘速度")}
                </>
              ) : key === "repair_items" ? (
                <>
                  {items.map((item, i) => (
                    <div className="flex gap-1" key={i}>
                      {idInput(
                        item,
                        (id) => patch({ items: items.map((old, j) => (i === j ? id : old)) }),
                        "item",
                        "修复材料",
                      )}
                      {items.length > 1 && (
                        <button
                          type="button"
                          className="action"
                          onClick={() => patch({ items: items.filter((_, j) => i !== j) })}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="action justify-start text-xs"
                    onClick={() => patch({ items: [...items, "minecraft:diamond"] })}
                  >
                    ＋ 同组材料
                  </button>
                  {amount("repair_amount", "恢复耐久")}
                </>
              ) : key === "ammunition" ? (
                <>
                  {idInput(row.item, (item) => patch({ item }), "item", "弹药 ID")}
                  <div className="flex flex-wrap gap-3 text-xs">
                    {Object.entries({
                      search_inventory: "搜索背包",
                      use_offhand: "使用副手",
                      use_in_creative: "创造模式可用",
                    }).map(([prop, name]) => (
                      <label key={prop}>
                        <input
                          type="checkbox"
                          checked={!!row[prop]}
                          onChange={(e) => patch({ [prop]: e.target.checked })}
                        />{" "}
                        {name}
                      </label>
                    ))}
                  </div>
                </>
              ) : key === "tags" ? (
                <input
                  aria-label="标签"
                  className="control"
                  value={String(entry)}
                  onChange={(e) => replace(e.target.value)}
                />
              ) : (
                <BlockChoice value={entry} set={replace} allowTag />
              )}
            </div>
            <button
              type="button"
              aria-label={"删除" + field.label + (index + 1)}
              className="action px-2 hover:text-red-300"
              onClick={() => change(rows.filter((_, i) => i !== index))}
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      })}
      <button type="button" className="action ghost-outline" onClick={add}>
        <Plus size={15} />
        添加{field.label}
      </button>
    </div>
  );
}
