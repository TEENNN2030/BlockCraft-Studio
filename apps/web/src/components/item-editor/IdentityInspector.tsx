import {
  NAMESPACE_REGEX,
  type ParsedItemDocument,
  SHORT_NAME_REGEX,
  type ValidationIssue,
} from "@mc-studio/bedrock";
import { Grid3X3, Pencil } from "lucide-react";
import { useState } from "react";
import { useProjectStore } from "../../store/projectStore.js";
import { TextureButton } from "../TexturePanel.js";
import { IssueLine } from "./IssueLine.js";
import { MENU_CATEGORY_OPTIONS, issuesForIdentity } from "./itemEditorUtils.js";

interface Props {
  doc: ParsedItemDocument;
  filePath: string;
  issues: ValidationIssue[];
  recipeCount: number;
  onNewRecipe: () => void;
}

function splitIdentifier(identifier: string): { namespace: string; shortId: string } {
  const index = identifier.indexOf(":");
  if (index < 0) return { namespace: "", shortId: identifier };
  return { namespace: identifier.slice(0, index), shortId: identifier.slice(index + 1) };
}

export function IdentityInspector({ doc, filePath, issues, recipeCount, onNewRecipe }: Props) {
  const patchItemMeta = useProjectStore((state) => state.patchItemMeta);
  const renameItem = useProjectStore((state) => state.renameItem);
  const current = splitIdentifier(doc.identifier);

  const [editing, setEditing] = useState(false);
  const [namespaceDraft, setNamespaceDraft] = useState(current.namespace);
  const [shortDraft, setShortDraft] = useState(current.shortId);
  const [renameError, setRenameError] = useState("");

  const identityIssues = issuesForIdentity(issues, filePath);
  const nameIssues = identityIssues.filter((issue) => issue.component === "minecraft:display_name");
  const iconIssues = identityIssues.filter(
    (issue) => issue.component === "minecraft:icon" || issue.code === "MISSING_ICON_COMPONENT",
  );
  const otherIssues = identityIssues.filter(
    (issue) => !nameIssues.includes(issue) && !iconIssues.includes(issue),
  );

  function startEditing() {
    setNamespaceDraft(current.namespace);
    setShortDraft(current.shortId);
    setRenameError("");
    setEditing(true);
  }

  function submitRename() {
    const nextNamespace = namespaceDraft.trim();
    const nextShortId = shortDraft.trim();
    if (!NAMESPACE_REGEX.test(nextNamespace) || nextNamespace === "minecraft") {
      setRenameError(
        "命名空间格式错误：需 2–32 位小写字母、数字或下划线，以字母开头，且不能使用 minecraft。",
      );
      return;
    }
    if (!SHORT_NAME_REGEX.test(nextShortId)) {
      setRenameError("物品 ID 格式错误：需以小写字母开头，只能包含小写字母、数字和下划线。");
      return;
    }
    try {
      renameItem(filePath, nextNamespace, nextShortId);
      setEditing(false);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-zinc-800 px-4 py-3.5">
        <h2 className="text-sm font-semibold text-zinc-100">物品信息</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          名称、标识符、贴图与创造栏分类。
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">显示名称</h3>
            <div className="space-y-1.5">
              <label htmlFor="meta-zh" className="block text-xs font-medium text-zinc-200">
                中文显示名
              </label>
              <input
                id="meta-zh"
                type="text"
                className="control w-full text-sm"
                value={doc.displayNameZh}
                onChange={(event) => patchItemMeta(filePath, { displayNameZh: event.target.value })}
                placeholder="例如：红宝石剑"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="meta-en" className="block text-xs font-medium text-zinc-200">
                英文显示名
              </label>
              <input
                id="meta-en"
                type="text"
                className="control w-full text-sm"
                value={doc.displayNameEn}
                onChange={(event) => patchItemMeta(filePath, { displayNameEn: event.target.value })}
                placeholder="e.g. Ruby Sword"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              名称会写入 RP/texts/zh_CN.lang 与 en_US.lang，并用于游戏内显示。
            </p>
            {nameIssues.map((issue, index) => (
              <IssueLine key={`${issue.code}:${index}`} issue={issue} />
            ))}
          </section>

          <section className="space-y-2.5 border-t border-zinc-800/70 pt-4">
            <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">标识符</h3>
            {!editing ? (
              <div className="flex items-center justify-between gap-2">
                <code className="min-w-0 rounded-md bg-zinc-950/70 px-2 py-1.5 font-mono text-xs break-all text-zinc-200">
                  {doc.identifier}
                </code>
                <button
                  type="button"
                  className="action min-h-8 shrink-0 border border-zinc-700 px-2.5 text-xs"
                  onClick={startEditing}
                >
                  <Pencil size={13} />
                  修改
                </button>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitRename();
                }}
              >
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 text-[11px] text-zinc-400">
                    命名空间
                    <input
                      aria-label="命名空间"
                      className="control w-full font-mono text-xs"
                      value={namespaceDraft}
                      autoCapitalize="off"
                      spellCheck={false}
                      onChange={(event) => setNamespaceDraft(event.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-[11px] text-zinc-400">
                    物品 ID
                    <input
                      aria-label="物品 ID"
                      className="control w-full font-mono text-xs"
                      value={shortDraft}
                      autoCapitalize="off"
                      spellCheck={false}
                      onChange={(event) => setShortDraft(event.target.value)}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-zinc-500">
                  新标识符：
                  <code className="text-zinc-300">
                    {namespaceDraft.trim() || "…"}:{shortDraft.trim() || "…"}
                  </code>
                </p>
                <p className="rounded-lg bg-zinc-950/60 p-2.5 text-[11px] leading-relaxed text-zinc-400">
                  修改后会同步更新物品文件名（BP/items/&lt;物品
                  ID&gt;.json）、display_name 语言键、语言文件与配方中的物品引用。脚本等其它引用不会被改写，请留意校验提示。
                </p>
                {renameError && (
                  <p role="alert" className="text-[11px] leading-relaxed text-red-300">
                    {renameError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="action min-h-8 px-3 text-xs"
                    onClick={() => setEditing(false)}
                  >
                    取消
                  </button>
                  <button type="submit" className="action primary min-h-8 px-3 text-xs">
                    保存修改
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="space-y-1.5 border-t border-zinc-800/70 pt-4">
            <label htmlFor="meta-cat" className="block text-xs font-medium text-zinc-200">
              创造栏分类
            </label>
            <select
              id="meta-cat"
              className="control w-full text-sm"
              value={doc.menuCategory}
              onChange={(event) =>
                patchItemMeta(filePath, {
                  menuCategory: event.target.value as ParsedItemDocument["menuCategory"],
                })
              }
            >
              {MENU_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </section>

          <section className="space-y-2 border-t border-zinc-800/70 pt-4">
            <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">贴图</h3>
            <TextureButton itemPath={filePath} />
            {iconIssues.map((issue, index) => (
              <IssueLine key={`${issue.code}:${index}`} issue={issue} />
            ))}
          </section>

          <section className="space-y-2 border-t border-zinc-800/70 pt-4">
            <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">合成配方</h3>
            <button
              type="button"
              className="action min-h-9 w-full border border-zinc-700 px-3 text-xs"
              onClick={onNewRecipe}
            >
              <Grid3X3 size={15} />
              {recipeCount ? `${recipeCount} 份配方 · 新建配方` : "为此物品新建配方"}
            </button>
          </section>

          {otherIssues.length > 0 && (
            <section className="space-y-2 border-t border-zinc-800/70 pt-4">
              <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">其它提示</h3>
              {otherIssues.map((issue, index) => (
                <IssueLine key={`${issue.code}:${index}`} issue={issue} />
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
