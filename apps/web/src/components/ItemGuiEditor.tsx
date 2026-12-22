import {
  type BedrockComponentSpec,
  COMPONENT_CATEGORY_LABELS,
  type ComponentCategory,
  type ComponentFieldSpec,
  ITEM_COMPONENT_CATALOG,
  type ItemMenuCategory,
  VirtualFileSystem,
  extractIconKey,
  getItemComponentSpec,
  listRegisteredItems,
  type parseItemDocument,
} from "@mc-studio/bedrock";
import { Check, Code2, Grid3X3, Plus, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { useProjectStore } from "../store/projectStore.js";

import { ItemPreview } from "./ItemPreview.js";
import { ItemChoices, ItemRules } from "./ItemRules.js";
import { Panel } from "./Panel.js";
import { RecipeEditor } from "./RecipeEditor.js";
import { TextureButton } from "./TexturePanel.js";

interface ItemGuiEditorProps {
  parsed: ReturnType<typeof parseItemDocument>;
  filePath: string;
  onSwitchToCode: () => void;
  onReferences: () => void;
}

const MENU_CATEGORY_OPTIONS: Array<{ value: ItemMenuCategory; label: string }> = [
  { value: "equipment", label: "装备（武器 / 护甲 / 工具）" },
  { value: "items", label: "物品（杂项 / 消耗品）" },
  { value: "nature", label: "自然（食物 / 植物 / 矿物）" },
  { value: "construction", label: "建筑（建材）" },
  { value: "none", label: "不在创造栏显示" },
];

const CATEGORY_FILTER_LIST: Array<{ id: "all" | ComponentCategory; label: string }> = [
  { id: "all", label: "全部" },
  ...(Object.entries(COMPONENT_CATEGORY_LABELS) as Array<[ComponentCategory, string]>).map(
    ([id, label]) => ({ id, label }),
  ),
];

function readFieldValue(spec: BedrockComponentSpec, rawValue: unknown, field: ComponentFieldSpec) {
  if (spec.id === "minecraft:icon") return extractIconKey(rawValue) ?? "";
  if (spec.valueMode === "primitive" || field.key === "$value") {
    return rawValue;
  }
  if (rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)) {
    return (rawValue as Record<string, unknown>)[field.key];
  }
  return undefined;
}

function writeFieldValue(
  spec: BedrockComponentSpec,
  rawValue: unknown,
  field: ComponentFieldSpec,
  nextFieldValue: unknown,
): unknown {
  if (
    spec.id === "minecraft:icon" &&
    rawValue &&
    typeof rawValue === "object" &&
    !Array.isArray(rawValue)
  ) {
    const textures =
      "textures" in rawValue && typeof rawValue.textures === "object" ? rawValue.textures : {};
    return { ...rawValue, textures: { ...textures, default: nextFieldValue } };
  }
  if (spec.valueMode === "primitive" || field.key === "$value") {
    return nextFieldValue;
  }
  const base =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? { ...(rawValue as Record<string, unknown>) }
      : { ...(spec.defaultValue as Record<string, unknown>) };
  if (
    Array.isArray(nextFieldValue) &&
    nextFieldValue.length === 0 &&
    ["use_on", "dispense_on"].includes(field.key)
  )
    delete base[field.key];
  else base[field.key] = nextFieldValue;
  return base;
}

export function ItemGuiEditor({
  parsed,
  filePath,
  onSwitchToCode,
  onReferences,
}: ItemGuiEditorProps) {
  const links = useProjectStore((s) => s.references.byPath.get(filePath)?.[0]?.incoming) ?? [];
  const {
    setItemComponentValue,
    deleteItemComponent,
    patchItemMeta,
    snapshot,
    namespace,
    validation,
  } = useProjectStore();
  const [metaError, setMetaError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | ComponentCategory>("all");

  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  if (!parsed.ok) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-md break-all text-sm text-red-400">{parsed.error}</p>
        <button
          type="button"
          onClick={onSwitchToCode}
          className="flex items-center gap-1.5 rounded bg-zinc-800 px-3 py-1.5 text-xs hover:bg-zinc-700"
        >
          <Code2 className="h-3.5 w-3.5" />
          切换到代码视图修复
        </button>
      </div>
    );
  }

  const { doc } = parsed;
  const item = listRegisteredItems(VirtualFileSystem.fromSnapshot(snapshot), filePath)[0];
  const recipeCount = new Set(links.filter((l) => l.role === "配方产物").map((l) => l.from)).size;
  const uses = new Set(links.filter((l) => l.role !== "配方产物").map((l) => l.from)).size;
  const attachedIds = Object.keys(doc.components);
  const attachedSet = new Set(attachedIds);

  const filteredCatalog = ITEM_COMPONENT_CATALOG.filter((spec) => {
    if (categoryFilter !== "all" && spec.category !== categoryFilter) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      spec.label.toLowerCase().includes(q) ||
      spec.id.toLowerCase().includes(q) ||
      spec.summary.toLowerCase().includes(q)
    );
  });

  function editName(patch: { displayNameZh?: string; displayNameEn?: string }) {
    try {
      patchItemMeta(filePath, patch);
      setMetaError("");
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : String(err));
    }
  }
  function handleAddComponent(spec: BedrockComponentSpec) {
    setItemComponentValue(
      filePath,
      spec.id,
      spec.id === "minecraft:tags"
        ? { tags: [namespace + ":material"] }
        : structuredClone(spec.defaultValue),
    );
    setPickerOpen(false);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="page grid items-start gap-4 lg:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)] lg:gap-6">
        <div className="min-w-0 space-y-4">
          {item && <ItemPreview item={item} />}
          <section className="surface">
            <h2 className="mb-4 text-base font-semibold">基本信息</h2>
            {metaError && (
              <p role="alert" className="text-sm text-red-300">
                {metaError}
              </p>
            )}
            <TextureButton itemPath={filePath} />
            <button
              type="button"
              className="action mb-2 w-full text-emerald-300"
              onClick={onReferences}
            >
              引用关系 · {recipeCount} 份产出配方 · {uses} 处用途
            </button>
            <button
              type="button"
              className="action mb-4 w-full border border-ink/12"
              onClick={() => setRecipeOpen(true)}
            >
              <Grid3X3 size={16} />
              {recipeCount ? `${recipeCount} 份配方 · 新建` : "为此物品新建配方"}
            </button>
            {recipeOpen && (
              <RecipeEditor
                output={doc.identifier}
                onClose={() => setRecipeOpen(false)}
                onSaved={() => setRecipeOpen(false)}
              />
            )}
            <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-1">
              <div>
                <label className="mb-1.5 block text-sm text-zinc-300" htmlFor="meta-zh">
                  中文显示名
                </label>
                <input
                  id="meta-zh"
                  type="text"
                  className="control w-full"
                  value={doc.displayNameZh}
                  onChange={(e) => editName({ displayNameZh: e.target.value })}
                  placeholder="例如：红宝石剑"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm text-zinc-300" htmlFor="meta-en">
                  英文显示名
                </label>
                <input
                  id="meta-en"
                  type="text"
                  className="control w-full"
                  value={doc.displayNameEn}
                  onChange={(e) => editName({ displayNameEn: e.target.value })}
                  placeholder="e.g. Ruby Sword"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm text-zinc-300" htmlFor="meta-cat">
                  创造栏分类
                </label>
                <select
                  id="meta-cat"
                  className="control w-full"
                  value={doc.menuCategory}
                  onChange={(e) =>
                    patchItemMeta(filePath, { menuCategory: e.target.value as ItemMenuCategory })
                  }
                >
                  {MENU_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>
        </div>
        <section className="surface">
          <ItemChoices />
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-base font-semibold">物品组件</h2>
            <span className="text-zinc-400">{attachedIds.length}</span>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="action primary ml-auto hidden md:inline-flex"
            >
              <Plus size={16} />
              添加组件
            </button>
          </div>
          {attachedIds.length === 0 && (
            <p className="py-6 text-zinc-400">还没有组件，点击「添加组件」开始配置。</p>
          )}
          {attachedIds.map((componentId) => {
            const spec = getItemComponentSpec(componentId);
            const rawValue = doc.components[componentId];
            const remove = (
              <button
                type="button"
                onClick={() => setPendingRemoval(componentId)}
                className="action px-2 text-zinc-400 hover:bg-red-500/10 hover:text-red-300"
                aria-label={"移除" + (spec?.label ?? componentId)}
              >
                <Trash2 size={16} />
              </button>
            );
            if (!spec)
              return (
                <div
                  key={componentId}
                  className="flex items-start gap-2 border-t border-ink/8 py-2"
                >
                  <details className="min-w-0 flex-1 py-2">
                    <summary className="cursor-pointer break-all text-zinc-300">
                      {componentId === "minecraft:icon"
                        ? "物品图标"
                        : componentId === "minecraft:display_name"
                          ? "名称引用"
                          : componentId}
                    </summary>
                    <code className="mt-2 block break-all text-xs text-zinc-400">
                      {componentId}
                    </code>
                    <pre className="mt-2 overflow-auto rounded-lg bg-zinc-950 p-3 text-xs">
                      {JSON.stringify(rawValue, null, 2)}
                    </pre>
                    <button
                      type="button"
                      className="action mt-2 text-emerald-300"
                      onClick={onSwitchToCode}
                    >
                      <Code2 size={16} />在 JSON 中编辑
                    </button>
                  </details>
                  {remove}
                </div>
              );

            return (
              <div key={componentId} className="border-t border-ink/8 py-3">
                <div className="flex items-center justify-between gap-2">
                  <details className="min-w-0 flex-1">
                    <summary className="cursor-pointer py-2 font-medium">{spec.label}</summary>
                    <div className="space-y-1 pb-2 text-xs leading-relaxed text-zinc-400">
                      <code className="break-all text-emerald-300">{spec.id}</code>
                      <p>{spec.summary}</p>
                      {spec.fields.map((field) => (
                        <p key={field.key}>
                          {field.label} · {field.description}
                        </p>
                      ))}
                    </div>
                  </details>
                  {remove}
                </div>
                {validation.issues
                  .filter((issue) => issue.path === filePath && issue.component === componentId)
                  .map((issue) => (
                    <p
                      key={`${issue.pointer}:${issue.message}`}
                      className={`mb-2 break-words text-xs ${issue.severity === "error" ? "text-red-300" : "text-amber-300"}`}
                    >
                      {issue.message}
                    </p>
                  ))}
                <div className="space-y-3">
                  {spec.fields.map((field) => {
                    const val = readFieldValue(spec, rawValue, field);
                    const inputId = componentId + "-" + field.key;
                    if (["rules", "block", "entity", "interaction"].includes(field.type))
                      return (
                        <div key={field.key} className="grid gap-2">
                          <span className="text-sm text-zinc-300">{field.label}</span>
                          <ItemRules
                            field={field}
                            namespace={namespace}
                            value={val}
                            change={(next) =>
                              setItemComponentValue(
                                filePath,
                                componentId,
                                writeFieldValue(spec, rawValue, field, next),
                              )
                            }
                          />
                        </div>
                      );
                    return (
                      <div
                        key={field.key}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <label htmlFor={inputId} className="text-sm text-zinc-400">
                          {field.label}
                        </label>
                        <div
                          className={`flex min-w-0 items-center gap-1.5 ${field.type === "enum" || field.type === "string" ? "w-full sm:w-auto" : ""}`}
                        >
                          {field.type === "boolean" && (
                            <button
                              id={inputId}
                              type="button"
                              role="switch"
                              aria-checked={Boolean(val)}
                              onClick={() =>
                                setItemComponentValue(
                                  filePath,
                                  componentId,
                                  writeFieldValue(spec, rawValue, field, !val),
                                )
                              }
                              className={`flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium transition ${
                                val
                                  ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                                  : "border-ink/12 bg-zinc-950 text-zinc-400"
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  val ? "bg-emerald-400" : "bg-zinc-600"
                                }`}
                              />
                              {val ? "已开启" : "已关闭"}
                            </button>
                          )}

                          {(field.type === "integer" || field.type === "number") && (
                            <>
                              <input
                                id={inputId}
                                type="number"
                                inputMode={field.type === "integer" ? "numeric" : "decimal"}
                                onFocus={(e) => e.target.select()}
                                min={field.min}
                                max={field.max}
                                step={field.step ?? (field.type === "integer" ? 1 : 0.1)}
                                className="control w-24 text-right sm:w-32"
                                value={typeof val === "number" ? val : ""}
                                onChange={(e) => {
                                  const num = e.target.valueAsNumber;
                                  if (!Number.isFinite(num)) return;
                                  setItemComponentValue(
                                    filePath,
                                    componentId,
                                    writeFieldValue(spec, rawValue, field, num),
                                  );
                                }}
                              />
                              {field.unit && (
                                <span className="w-6 text-xs text-zinc-400">{field.unit}</span>
                              )}
                            </>
                          )}

                          {field.type === "string" && (
                            <input
                              id={inputId}
                              type="text"
                              placeholder={field.placeholder}
                              className="control w-full sm:w-48"
                              value={typeof val === "string" ? val : ""}
                              onChange={(e) =>
                                setItemComponentValue(
                                  filePath,
                                  componentId,
                                  writeFieldValue(spec, rawValue, field, e.target.value),
                                )
                              }
                            />
                          )}

                          {field.type === "enum" && (
                            <select
                              id={inputId}
                              className="control w-full sm:w-48"
                              value={typeof val === "string" ? val : ""}
                              onChange={(e) =>
                                setItemComponentValue(
                                  filePath,
                                  componentId,
                                  writeFieldValue(spec, rawValue, field, e.target.value),
                                )
                              }
                            >
                              {field.options?.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="action primary mt-2 w-full md:hidden"
            onClick={() => setPickerOpen(true)}
          >
            <Plus size={17} />
            添加组件
          </button>
        </section>
      </div>
      {pendingRemoval && (
        <Panel layout="confirm" title="移除组件" onClose={() => setPendingRemoval(null)}>
          <div className="space-y-5 p-5">
            <p className="break-all">
              确定移除「{getItemComponentSpec(pendingRemoval)?.label ?? pendingRemoval}」吗？
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="action" onClick={() => setPendingRemoval(null)}>
                取消
              </button>
              <button
                type="button"
                className="action bg-red-600 text-[#fff] hover:bg-red-500 hover:text-[#fff]"
                onClick={() => {
                  deleteItemComponent(filePath, pendingRemoval);
                  setPendingRemoval(null);
                }}
              >
                移除组件
              </button>
            </div>
          </div>
        </Panel>
      )}
      {pickerOpen && (
        <Panel layout="picker" title="添加组件" onClose={() => setPickerOpen(false)}>
          <div className="flex shrink-0 flex-wrap gap-2 border-b border-ink/8 p-3 sm:p-4">
            <div className="relative min-w-0 flex-1 md:basis-full">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400"
                size={16}
              />
              <input
                type="search"
                aria-label="搜索组件"
                placeholder="名称、用途或 ID"
                className="control w-full pl-9"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              aria-label="组件分类"
              className="control max-w-[45%] md:hidden"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as ComponentCategory | "all")}
            >
              {CATEGORY_FILTER_LIST.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <div className="hidden flex-wrap gap-1 md:flex">
              {CATEGORY_FILTER_LIST.map((cat) => (
                <button
                  type="button"
                  className="action px-2"
                  key={cat.id}
                  aria-pressed={categoryFilter === cat.id}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid min-h-0 flex-1 content-start grid-cols-1 gap-2.5 overflow-y-auto p-4 sm:grid-cols-2">
            {filteredCatalog.map((spec) => {
              const alreadyAdded = attachedSet.has(spec.id);
              return (
                <div
                  key={spec.id}
                  className="flex flex-col justify-between rounded-lg border border-ink/8 bg-zinc-950/70 p-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{spec.label}</span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {COMPONENT_CATEGORY_LABELS[spec.category]}
                      </span>
                    </div>
                    <code className="mt-0.5 block font-mono break-all text-xs text-zinc-400">
                      {spec.id}
                    </code>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{spec.summary}</p>
                  </div>

                  <div className="mt-3 flex justify-end">
                    {alreadyAdded ? (
                      <span className="flex items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] text-emerald-400">
                        <Check className="h-3 w-3" />
                        已添加
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAddComponent(spec)}
                        className="action primary"
                      >
                        <Plus className="h-3 w-3" />
                        添加此组件
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredCatalog.length === 0 && (
              <p className="col-span-full py-8 text-center text-xs text-zinc-500">
                没有匹配的组件，试试其他关键词。
              </p>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
