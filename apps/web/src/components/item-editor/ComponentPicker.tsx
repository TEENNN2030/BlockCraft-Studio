import {
  COMPONENT_CATEGORY_LABELS,
  type ComponentCategory,
  ITEM_COMPONENT_CATALOG,
  type BedrockComponentSpec,
  type ComponentFieldSpec,
} from "@mc-studio/bedrock";
import { Check, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Panel } from "../Panel.js";
import { isIdentityComponent } from "./itemEditorUtils.js";

const CATEGORY_ORDER: ComponentCategory[] = [
  "basic",
  "combat",
  "food",
  "equipment",
  "visual",
  "behavior",
];

function defaultPreview(spec: BedrockComponentSpec): string {
  if (spec.valueMode === "primitive") {
    const field: ComponentFieldSpec | undefined = spec.fields[0];
    if (!field) return String(spec.defaultValue);
    if (field.type === "boolean") return spec.defaultValue === true ? "默认开启" : "默认关闭";
    if (field.type === "enum") {
      return field.options?.find((option) => option.value === spec.defaultValue)?.label ?? "";
    }
    return `默认 ${spec.defaultValue}${field.unit ? ` ${field.unit}` : ""}`;
  }
  const record = spec.defaultValue as Record<string, unknown>;
  return spec.fields
    .slice(0, 2)
    .map((field) => `${field.label} ${String(record[field.key] ?? "")}`)
    .join(" · ");
}

interface Props {
  attached: ReadonlySet<string>;
  onClose: () => void;
  onPick: (spec: BedrockComponentSpec) => void;
}

export function ComponentPicker({ attached, onClose, onPick }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | ComponentCategory>("all");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  const catalog = useMemo(
    () => ITEM_COMPONENT_CATALOG.filter((spec) => !isIdentityComponent(spec.id)),
    [],
  );
  const search = query.trim().toLowerCase();
  const visible = catalog.filter((spec) => {
    if (category !== "all" && spec.category !== category) return false;
    if (!search) return true;
    return (
      spec.label.toLowerCase().includes(search) ||
      spec.id.toLowerCase().includes(search) ||
      spec.summary.toLowerCase().includes(search)
    );
  });
  const groups = CATEGORY_ORDER.map((id) => ({
    id,
    label: COMPONENT_CATEGORY_LABELS[id],
    specs: visible.filter((spec) => spec.category === id),
  })).filter((group) => group.specs.length > 0);

  return (
    <Panel title="添加组件" layout="picker" onClose={onClose}>
      <div className="shrink-0 space-y-2.5 border-b border-zinc-800 p-3 sm:p-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400"
            size={16}
          />
          <input
            ref={searchRef}
            type="search"
            aria-label="搜索组件"
            placeholder="搜索组件名称、用途或 ID"
            className="control w-full pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            className="action min-h-8 px-2.5 text-xs"
            aria-pressed={category === "all"}
            onClick={() => setCategory("all")}
          >
            全部
          </button>
          {CATEGORY_ORDER.map((id) => (
            <button
              type="button"
              className="action min-h-8 px-2.5 text-xs"
              key={id}
              aria-pressed={category === id}
              onClick={() => setCategory(id)}
            >
              {COMPONENT_CATEGORY_LABELS[id]}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {groups.length === 0 ? (
          <p className="py-10 text-center text-xs text-zinc-400">
            没有匹配的组件，试试其他关键词或分类。
          </p>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <section key={group.id}>
                <h3 className="mb-2 text-[11px] font-medium tracking-wide text-zinc-500">
                  {group.label}
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {group.specs.map((spec) => {
                    const added = attached.has(spec.id);
                    return (
                      <div
                        key={spec.id}
                        className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-3"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-zinc-100">
                              {spec.label}
                            </span>
                            <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              {defaultPreview(spec)}
                            </span>
                          </div>
                          <code className="mt-0.5 block font-mono break-all text-[11px] text-emerald-300/80">
                            {spec.id}
                          </code>
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                            {spec.summary}
                          </p>
                        </div>
                        <div className="mt-3 flex justify-end">
                          {added ? (
                            <button
                              type="button"
                              onClick={() => onPick(spec)}
                              aria-label={`查看已添加的${spec.label}`}
                              className="flex min-h-8 items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-zinc-700"
                            >
                              <Check className="h-3 w-3" />
                              已添加
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPick(spec)}
                              aria-label={`添加 ${spec.label}`}
                              className="action primary min-h-8 px-3 text-xs"
                            >
                              <Plus className="h-3 w-3" />
                              添加
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
