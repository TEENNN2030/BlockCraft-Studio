import {
  PLACEHOLDER_PNG_BASE64,
  type ParsedItemDocument,
  type ValidationIssue,
} from "@mc-studio/bedrock";
import { ArrowUpRight, Pencil } from "lucide-react";
import { TemplateArt, itemIllustrationId } from "../ItemArt.js";
import {
  MENU_CATEGORY_LABELS,
  RARITY_TEXT_COLORS,
  RARITY_TINTS,
  buildItemStats,
  buildTraitChips,
  isIdentityComponent,
  rarityOf,
} from "./itemEditorUtils.js";

const SEVERITY_META: Record<
  ValidationIssue["severity"],
  { label: string; badge: string; card: string }
> = {
  error: {
    label: "错误",
    badge: "border-red-400/40 bg-red-500/15 text-red-200",
    card: "border-red-400/25 bg-red-400/5",
  },
  warning: {
    label: "警告",
    badge: "border-amber-400/40 bg-amber-500/15 text-amber-200",
    card: "border-amber-400/25 bg-amber-400/5",
  },
  info: {
    label: "提示",
    badge: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    card: "border-sky-400/25 bg-sky-400/5",
  },
};

interface Props {
  doc: ParsedItemDocument;
  iconBase64?: string;
  texturePath?: string;
  issues: ValidationIssue[];
  onEditIdentity: () => void;
  onSelectComponent: (id: string) => void;
}

export function ItemPreview({
  doc,
  iconBase64,
  texturePath,
  issues,
  onEditIdentity,
  onSelectComponent,
}: Props) {
  const name = doc.displayNameZh || doc.displayNameEn || doc.identifier;
  const hasTexture = Boolean(iconBase64 && iconBase64 !== PLACEHOLDER_PNG_BASE64);
  const kind = itemIllustrationId(doc.components);
  const rarity = rarityOf(doc.components);
  const tint = RARITY_TINTS[rarity] ?? "#8498af";
  const nameColor = RARITY_TEXT_COLORS[rarity] ?? "#ffffff";
  const categoryLabel = MENU_CATEGORY_LABELS[doc.menuCategory] ?? "物品";
  const stats = buildItemStats(doc.components);
  const traits = buildTraitChips(doc.components);

  const sortedIssues = [...issues].sort((a, b) => {
    const order = { error: 0, warning: 1, info: 2 } as const;
    return order[a.severity] - order[b.severity];
  });

  function focusIssue(issue: ValidationIssue) {
    if (issue.component && !isIdentityComponent(issue.component)) {
      onSelectComponent(issue.component);
    } else {
      onEditIdentity();
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8 sm:py-8">
      <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-5 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(420px circle at 18% 24%, ${tint}26, transparent 62%), radial-gradient(circle at 1px 1px, rgb(255 255 255 / 0.045) 1px, transparent 0)`,
            backgroundSize: "auto, 16px 16px",
            backgroundRepeat: "no-repeat, repeat",
          }}
        />
        <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-7">
          <div
            className="relative grid size-40 shrink-0 place-items-center rounded-2xl border border-white/5 bg-zinc-950/70 sm:size-44"
            style={{ boxShadow: `inset 0 0 64px ${tint}24, 0 22px 44px -24px ${tint}66` }}
          >
            <span
              aria-hidden="true"
              className="absolute inset-2 rounded-xl border border-white/5"
            />
            {hasTexture ? (
              <img
                src={`data:image/png;base64,${iconBase64}`}
                alt={name}
                className="relative size-28 object-contain [image-rendering:pixelated] drop-shadow-[0_10px_14px_rgba(0,0,0,0.45)] sm:size-32"
              />
            ) : (
              <span className="relative size-24 drop-shadow-[0_8px_0_rgb(0_0_0/0.25)] sm:size-28">
                <TemplateArt id={kind} />
              </span>
            )}
            {!hasTexture && (
              <span
                className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-full border border-zinc-700/80 bg-zinc-950/85 px-2 py-0.5 text-[10px] whitespace-nowrap text-zinc-400"
                title={texturePath}
              >
                {iconBase64 ? "默认占位图" : "缺少贴图"}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <span className="rounded-md border border-zinc-700/80 bg-zinc-950/60 px-2 py-0.5 text-[11px] text-zinc-300">
                {categoryLabel}
              </span>
              <span className="text-[11px] tracking-wide text-zinc-500">物品</span>
            </div>
            <h2
              className="mt-2 truncate text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl"
              title={name}
            >
              {name}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-zinc-400 sm:justify-start">
              <code className="rounded bg-zinc-950/70 px-1.5 py-0.5 text-zinc-300">
                {doc.identifier}
              </code>
              {doc.displayNameEn && doc.displayNameEn !== name && (
                <span className="truncate">{doc.displayNameEn}</span>
              )}
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
              <button
                type="button"
                className="action min-h-9 border border-zinc-700 px-3 text-xs"
                onClick={onEditIdentity}
              >
                <Pencil size={14} />
                编辑名称与标识符
              </button>
            </div>
          </div>
        </div>

        <div className="relative mt-6 sm:mt-7">
          <p className="mb-2 text-center text-[11px] tracking-wide text-zinc-500 sm:text-left">
            游戏内提示预览
          </p>
          <div
            className="mx-auto w-full max-w-sm rounded-md px-3.5 py-2.5 sm:mx-0"
            style={{
              backgroundColor: "#100010f2",
              border: "2px solid #2a0a5e",
              boxShadow: "inset 0 0 0 2px #100010, 0 12px 28px -12px rgba(0,0,0,0.7)",
            }}
          >
            <p className="text-[15px] leading-6 font-medium" style={{ color: nameColor }}>
              {name}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-400 italic">
              {categoryLabel}
              {doc.displayNameEn && doc.displayNameEn !== name ? ` · ${doc.displayNameEn}` : ""}
            </p>
            {stats.length > 0 && (
              <div className="mt-1.5 space-y-0.5 text-xs leading-5">
                {stats.map((stat) => (
                  <p
                    key={stat.label}
                    style={{ color: stat.tone === "combat" ? "#55ff55" : "#aaaaaa" }}
                  >
                    {stat.tooltip}
                  </p>
                ))}
              </div>
            )}
            {traits.length > 0 && (
              <p className="mt-1.5 text-[11px] leading-5 text-zinc-400">{traits.join(" · ")}</p>
            )}
            {stats.length === 0 && traits.length === 0 && (
              <p className="mt-1.5 text-xs text-zinc-500">尚未配置属性组件</p>
            )}
          </div>
        </div>
      </section>

      {stats.length > 0 && (
        <section className="mt-6">
          <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">属性摘要</h3>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-4 sm:grid-cols-3">
            {stats.map((stat) => (
              <div key={stat.label} className="min-w-0">
                <dt className="text-[11px] text-zinc-500">{stat.label}</dt>
                <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums text-zinc-100">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {sortedIssues.length > 0 && (
        <section className="mt-6">
          <h3 className="text-[11px] font-medium tracking-wide text-zinc-500">此物品的校验提示</h3>
          <div className="mt-2 space-y-2">
            {sortedIssues.map((issue, index) => {
              const meta = SEVERITY_META[issue.severity];
              return (
                <button
                  type="button"
                  key={`${issue.code}:${issue.pointer ?? ""}:${index}`}
                  onClick={() => focusIssue(issue)}
                  className={`block w-full rounded-xl border p-3 text-left hover:border-zinc-600 ${meta.card}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                      <strong className="text-[13px] text-zinc-100">{issue.title}</strong>
                    </span>
                    <ArrowUpRight size={15} className="shrink-0 text-zinc-500" />
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-zinc-300">
                    {issue.message}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
