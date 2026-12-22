import { ITEM_TEMPLATES, type ItemTemplateId, type ItemTemplateSpec } from "@mc-studio/bedrock";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useMemo, useState } from "react";
import type { EditorDraft } from "../store/backup.js";
import { guardDraft, useEditorDraft } from "../store/editorDraft.js";
import { useProjectStore } from "../store/projectStore.js";
import { TemplateArt } from "./ItemArt.js";

interface CreateItemViewProps {
  onCreated: (itemPath: string) => void;
  recovered?: Extract<EditorDraft, { kind: "item" }>;
  onBack: () => void;
}

export function CreateItemView({ onCreated, onBack, recovered }: CreateItemViewProps) {
  const { namespace, snapshot, addItemFromTemplate } = useProjectStore();
  const initialTemplate = ITEM_TEMPLATES[0] as ItemTemplateSpec;

  const [selectedTemplateId, setSelectedTemplateId] = useState<ItemTemplateId>(
    recovered?.template ?? initialTemplate.id,
  );
  const [itemId, setItemId] = useState(recovered?.id ?? initialTemplate.defaultIdSuggestion);
  const [displayNameZh, setDisplayNameZh] = useState(
    recovered?.zh ?? initialTemplate.defaultNameZhSuggestion,
  );
  const [displayNameEn, setDisplayNameEn] = useState(recovered?.en ?? "");
  const [error, setError] = useState<string | null>(null);

  const selectedTemplate =
    ITEM_TEMPLATES.find((tpl) => tpl.id === selectedTemplateId) ?? initialTemplate;

  function handleSelectTemplate(tpl: ItemTemplateSpec) {
    setSelectedTemplateId(tpl.id);
    setItemId(tpl.defaultIdSuggestion);
    setDisplayNameZh(tpl.defaultNameZhSuggestion);
    setDisplayNameEn("");
    setError(null);
  }

  const draft = useMemo(() => {
    if (
      itemId === selectedTemplate.defaultIdSuggestion &&
      displayNameZh === selectedTemplate.defaultNameZhSuggestion &&
      !displayNameEn
    )
      return;
    return {
      kind: "item" as const,
      template: selectedTemplate.id,
      id: itemId,
      zh: displayNameZh,
      en: displayNameEn,
    };
  }, [selectedTemplate, itemId, displayNameZh, displayNameEn]);
  useEditorDraft(draft, () => handleSelectTemplate(selectedTemplate), handleSubmit);

  function handleSubmit() {
    setError(null);
    const trimmedId = itemId.trim();
    const targetPath = `BP/items/${trimmedId}.json`;
    if (snapshot.files[targetPath]) {
      setError(`物品 "${namespace}:${trimmedId}" 已存在，请更换英文 ID。`);
      return false;
    }

    try {
      const createdPath = addItemFromTemplate({
        templateId: selectedTemplateId,
        id: trimmedId,
        displayNameZh: displayNameZh.trim() || trimmedId,
        displayNameEn: displayNameEn.trim() || undefined,
      });
      onCreated(createdPath);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="page max-w-5xl space-y-5">
        <div className="flex items-center gap-3">
          <button type="button" className="action px-2" onClick={() => guardDraft(onBack)}>
            <ArrowLeft size={17} />
            物品库
          </button>
          <h1 className="border-l border-ink/8 pl-4 text-xl font-semibold">新建物品</h1>
        </div>
        <section>
          <h2 className="mb-3 font-medium text-zinc-300">选择模板</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {ITEM_TEMPLATES.map((tpl) => {
              const selected = tpl.id === selectedTemplateId;
              return (
                <button
                  type="button"
                  key={tpl.id}
                  aria-pressed={selected}
                  onClick={() => {
                    if (!selected) guardDraft(() => handleSelectTemplate(tpl));
                  }}
                  className={`relative flex flex-col items-center gap-2 rounded-xl border px-2 py-4 sm:py-5 ${selected ? "border-emerald-500 bg-emerald-500/10" : "border-ink/8 bg-zinc-900 hover:border-ink/20"}`}
                >
                  {selected && (
                    <Check size={17} className="absolute top-2 right-2 text-emerald-400" />
                  )}
                  <span className="size-10 sm:size-12">
                    <TemplateArt id={tpl.id} />
                  </span>
                  <strong className="font-semibold">{tpl.name}</strong>
                  <span className="hidden text-xs text-zinc-400 sm:block">{tpl.tagline}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {selectedTemplate.description}
          </p>
        </section>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleSubmit();
          }}
          className="surface space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">基本信息</h2>
            <code className="truncate text-xs text-emerald-400">
              {namespace}:{itemId.trim() || "..."}
            </code>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="grid min-w-0 gap-2 text-zinc-300">
              物品 ID
              <input
                className="control"
                type="text"
                required
                autoCapitalize="off"
                spellCheck={false}
                placeholder="小写字母、数字、下划线"
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
              />
            </label>
            <label className="grid min-w-0 gap-2 text-zinc-300">
              中文显示名
              <input
                className="control"
                type="text"
                required
                value={displayNameZh}
                onChange={(e) => setDisplayNameZh(e.target.value)}
              />
            </label>
            <label className="grid min-w-0 gap-2 text-zinc-300">
              英文显示名（选填）
              <input
                className="control"
                type="text"
                placeholder="留空则使用中文名"
                value={displayNameEn}
                onChange={(e) => setDisplayNameEn(e.target.value)}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="break-words text-red-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button className="action" type="button" onClick={() => guardDraft(onBack)}>
              取消
            </button>
            <button className="action primary flex-1 sm:flex-none" type="submit">
              创建并编辑
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
