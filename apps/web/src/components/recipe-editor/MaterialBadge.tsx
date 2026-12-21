import type { MaterialStatus, MaterialTone } from "./recipeEditorUtils.js";

const TONES: Record<MaterialTone, string> = {
  emerald: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  sky: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  amber: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  red: "border-red-400/40 bg-red-400/10 text-red-200",
};

export function MaterialBadge({
  status,
  className = "",
}: {
  status: MaterialStatus;
  className?: string;
}) {
  return (
    <span
      data-material-badge={status.source}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium ${TONES[status.tone]} ${className}`}
    >
      {status.badge}
    </span>
  );
}
