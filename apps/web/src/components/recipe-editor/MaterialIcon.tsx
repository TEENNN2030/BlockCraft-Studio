import type { RecipeMaterialCategory } from "@mc-studio/bedrock";
import {
  Apple,
  Blocks,
  Box,
  CircleHelp,
  Feather,
  Gem,
  Hammer,
  Layers,
  Leaf,
  Package,
  Pickaxe,
  Shield,
  Sword,
  Trees,
  TriangleAlert,
  Zap,
} from "lucide-react";
import type { ComponentType } from "react";
import { type MaterialStatus, hasRealProjectTexture } from "./recipeEditorUtils.js";

type IconComponent = ComponentType<{ size?: number; className?: string }>;

const CATEGORY_ICONS: Record<RecipeMaterialCategory, IconComponent> = {
  wood: Trees,
  stone: Blocks,
  metal: Hammer,
  gem: Gem,
  mob: Feather,
  plant: Leaf,
  food: Apple,
  tool: Pickaxe,
  weapon: Sword,
  armor: Shield,
  redstone: Zap,
  building: Layers,
  misc: Package,
};

const CATEGORY_TONES: Record<RecipeMaterialCategory, string> = {
  wood: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  stone: "border-zinc-500/40 bg-zinc-500/15 text-zinc-200",
  metal: "border-slate-400/30 bg-slate-400/10 text-slate-200",
  gem: "border-cyan-400/30 bg-cyan-400/10 text-cyan-200",
  mob: "border-pink-400/30 bg-pink-400/10 text-pink-200",
  plant: "border-lime-400/30 bg-lime-400/10 text-lime-200",
  food: "border-orange-400/30 bg-orange-400/10 text-orange-200",
  tool: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  weapon: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  armor: "border-violet-400/30 bg-violet-400/10 text-violet-200",
  redstone: "border-red-400/30 bg-red-400/10 text-red-200",
  building: "border-stone-400/30 bg-stone-400/10 text-stone-200",
  misc: "border-zinc-400/30 bg-zinc-400/10 text-zinc-300",
};

const SIZE_CLASSES = {
  xs: "size-5 rounded-md",
  sm: "size-7 rounded-lg",
  md: "size-9 rounded-lg",
  lg: "size-11 rounded-xl",
} as const;

const ICON_SIZES = { xs: 12, sm: 16, md: 20, lg: 24 } as const;

interface Props {
  status: MaterialStatus;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}

/**
 * Renders a project texture when the project provides a real PNG. Vanilla
 * catalog entries and project items without a usable texture use an explicit
 * category placeholder instead of pretending to have a real texture.
 */
export function MaterialIcon({ status, size = "md", className = "" }: Props) {
  const base = `grid shrink-0 place-items-center overflow-hidden border ${SIZE_CLASSES[size]} ${className}`;
  if (status.source === "project" && hasRealProjectTexture(status)) {
    return (
      <span
        className={`${base} border-emerald-400/30 bg-zinc-950`}
        data-material-texture="project"
        data-material-source="project"
      >
        <img
          src={`data:image/png;base64,${status.iconBase64}`}
          alt=""
          draggable={false}
          className="size-full object-contain [image-rendering:pixelated]"
        />
      </span>
    );
  }
  if (status.source === "project") {
    return (
      <span
        className={`${base} border-emerald-400/30 bg-emerald-400/10 text-emerald-200`}
        data-material-texture="placeholder"
        data-material-source="project"
        title="占位图示：项目物品没有可用的自定义贴图"
      >
        <Box size={ICON_SIZES[size]} aria-hidden="true" />
      </span>
    );
  }
  if (status.source === "vanilla" && status.category) {
    const Icon = CATEGORY_ICONS[status.category];
    return (
      <span
        className={`${base} ${CATEGORY_TONES[status.category]}`}
        data-material-texture="placeholder"
        data-material-source="vanilla"
        data-material-category={status.category}
        title="占位图示：本地未内置原版贴图"
      >
        <Icon size={ICON_SIZES[size]} aria-hidden="true" />
      </span>
    );
  }
  if (status.source === "unknown") {
    return (
      <span
        className={`${base} border-amber-400/40 bg-amber-400/10 text-amber-200`}
        data-material-texture="placeholder"
        data-material-source="unknown"
        title="无法确认此物品是否存在"
      >
        <CircleHelp size={ICON_SIZES[size]} aria-hidden="true" />
      </span>
    );
  }
  if (status.source === "invalid") {
    return (
      <span
        className={`${base} border-red-400/40 bg-red-400/10 text-red-200`}
        data-material-texture="placeholder"
        data-material-source="invalid"
        title="无法识别的物品 ID"
      >
        <TriangleAlert size={ICON_SIZES[size]} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className={`${base} border-amber-400/40 bg-amber-400/10 text-amber-200`}
      data-material-texture="placeholder"
      data-material-source="custom"
      title="自定义或外部物品 ID"
    >
      <Package size={ICON_SIZES[size]} aria-hidden="true" />
    </span>
  );
}
