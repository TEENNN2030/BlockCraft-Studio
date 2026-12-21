import type { TextureAsset, TextureStatus } from "@mc-studio/bedrock";
import { ImageIcon, TriangleAlert } from "lucide-react";

export const TEXTURE_STATUS_LABELS: Record<TextureStatus, string> = {
  real: "真实贴图",
  placeholder: "默认占位图",
  missing: "缺失贴图",
};

const STATUS_STYLES: Record<TextureStatus, string> = {
  real: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  placeholder: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  missing: "border-red-400/30 bg-red-400/10 text-red-300",
};

const STATUS_DOTS: Record<TextureStatus, string> = {
  real: "bg-emerald-400",
  placeholder: "bg-amber-300",
  missing: "bg-red-400",
};

export function TextureStatusBadge({
  status,
  className = "",
}: {
  status: TextureStatus;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] leading-4 font-medium ${STATUS_STYLES[status]} ${className}`}
    >
      <span className={`size-1.5 rounded-full ${STATUS_DOTS[status]}`} />
      {TEXTURE_STATUS_LABELS[status]}
    </span>
  );
}

/** Visual thumbnail that never pretends a placeholder or missing texture is real artwork. */
export function TextureThumb({
  asset,
  imageClassName = "max-h-24 max-w-full",
}: {
  asset: TextureAsset;
  imageClassName?: string;
}) {
  if (asset.status === "real" && asset.base64) {
    return (
      <img
        alt=""
        loading="lazy"
        src={`data:image/png;base64,${asset.base64}`}
        className={`object-contain [image-rendering:pixelated] ${imageClassName}`}
      />
    );
  }
  if (asset.status === "placeholder") {
    return (
      <span className="flex flex-col items-center gap-1.5 text-amber-300">
        <ImageIcon size={28} />
        <span className="text-[10px] leading-4">默认占位图</span>
      </span>
    );
  }
  return (
    <span className="flex flex-col items-center gap-1.5 text-red-300">
      <TriangleAlert size={28} />
      <span className="text-[10px] leading-4">缺失贴图</span>
    </span>
  );
}
