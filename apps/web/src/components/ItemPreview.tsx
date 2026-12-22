import { useState } from "react";
import { PLACEHOLDER_PNG_BASE64, type RegisteredItemSummary } from "@mc-studio/bedrock";
import { TemplateArt } from "./ItemArt.js";
const rarity: Record<string, [string, string]> = {
  common: ["普通", "#ffffff"],
  uncommon: ["罕见", "#ffff55"],
  rare: ["稀有", "#55ffff"],
  epic: ["史诗", "#ff55ff"],
};
export function ItemPreview({ item }: { item: RegisteredItemSummary }) {
  const [mode, setMode] = useState("背包");
  const [light, setLight] = useState(false);
  const [english, setEnglish] = useState(false);
  const c = item.components;
  const field = (key: string, prop: string) =>
    (c["minecraft:" + key] as Record<string, unknown> | undefined)?.[prop];
  const [label, color] = rarity[String(c["minecraft:rarity"])] ?? rarity.common!;
  const custom = item.iconBase64 && item.iconBase64 !== PLACEHOLDER_PNG_BASE64;
  const hand = mode === "手持";
  const name = field("display_name", "value");
  const localized = english ? item.displayNameEn : item.displayNameZh;
  const title =
    name && name !== "item." + item.identifier + ".name"
      ? String(name)
      : localized || item.identifier;
  const stats = [
    ["攻击伤害", c["minecraft:damage"], ""],
    ["最大耐久", field("durability", "max_durability"), ""],
    ["护甲", field("wearable", "protection"), ""],
    ["恢复饥饿值", field("food", "nutrition"), ""],
    ["冷却", field("cooldown", "duration"), " 秒"],
    ["使用耗时", field("use_modifiers", "use_duration"), " 秒"],
    ["堆叠上限", c["minecraft:max_stack_size"], ""],
  ];
  const glint = c["minecraft:glint"] === true;
  const icon = (
    <span className={"relative block " + (hand ? "size-24 rotate-[-16deg]" : "size-10")}>
      {custom ? (
        <img
          className="size-full object-contain [image-rendering:pixelated]"
          alt=""
          src={"data:image/png;base64," + item.iconBase64}
        />
      ) : (
        <TemplateArt
          id={
            c["minecraft:wearable"]
              ? "armor_piece"
              : c["minecraft:food"]
                ? "food_consumable"
                : c["minecraft:damage"]
                  ? "weapon_sword"
                  : c["minecraft:cooldown"]
                    ? "skill_gadget"
                    : "blank_item"
          }
        />
      )}
      {glint && (
        <span
          className="absolute inset-0 animate-pulse bg-linear-to-tr from-purple-600/60 via-fuchsia-200/70 to-violet-600/50 mix-blend-screen"
          style={
            custom
              ? {
                  mask:
                    "url(data:image/png;base64," + item.iconBase64 + ") center/contain no-repeat",
                }
              : undefined
          }
        />
      )}
    </span>
  );
  return (
    <section className="surface space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="font-semibold">实时预览</h2>
        <div>
          <button
            type="button"
            className="action px-2 text-xs"
            onClick={() => setEnglish(!english)}
          >
            {english ? "EN" : "中文"}
          </button>
          <button type="button" className="action px-2 text-xs" onClick={() => setLight(!light)}>
            {light ? "浅背景" : "深背景"}
          </button>
        </div>
      </div>
      <div className="flex gap-1">
        {["背包", "快捷栏", "手持"].map((m) => (
          <button
            key={m}
            type="button"
            className="action min-h-8 flex-1 px-1 text-xs"
            aria-pressed={m === mode}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <div className={"space-y-3 rounded-lg p-3 " + (light ? "bg-[#aecbd3]" : "bg-[#202330]")}>
        <div className="flex min-h-16 items-center justify-center">
          {hand ? (
            <div className="relative pb-3">
              <div className="absolute -bottom-1 left-0 h-10 w-14 -rotate-12 border-b-8 border-[#985632] bg-[#cc8959]" />
              {icon}
            </div>
          ) : mode === "背包" ? (
            <div className="border-4 border-[#dedede] bg-[#858585] p-2 shadow-[inset_3px_3px_#444]">
              {icon}
            </div>
          ) : (
            <div className="grid w-full grid-cols-9 border-2 border-[#bababa] bg-black/60">
              {Array.from({ length: 9 }, (_, i) => (
                <span
                  className={
                    "flex aspect-square min-w-0 items-center justify-center border border-[#777] " +
                    (i === 4 ? "outline-2 outline-white [&>span]:size-full" : "")
                  }
                  key={i}
                >
                  {i === 4 && icon}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-1 border-2 border-[#592784] bg-[#100719] p-3 text-sm break-all text-[#ddd] shadow-lg">
          <strong style={{ color }}>{title}</strong>
          <p className="text-xs" style={{ color }}>
            {label}
            {glint ? " · 附魔流光" : ""}
          </p>
          {stats.map(
            ([k, v, u]) =>
              typeof v === "number" && (
                <div key={String(k)} className="flex justify-between gap-2">
                  <span>{String(k)}</span>
                  <span className="text-[#85bcff]">
                    {v}
                    {String(u)}
                  </span>
                </div>
              ),
          )}
          <code className="block pt-1 text-xs text-[#aaa]">{item.identifier}</code>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-zinc-400">
        {!custom && "当前为示意图，请绑定实际贴图。"}显示配置值，手持姿态与流光为模拟效果。
        {c["minecraft:cooldown"] || c["minecraft:custom_components"]
          ? "脚本技能需在游戏内体验。"
          : ""}
      </p>
    </section>
  );
}
