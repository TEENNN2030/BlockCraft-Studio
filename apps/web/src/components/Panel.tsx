import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

interface PanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  layout?: "drawer" | "picker" | "confirm" | "sheet" | "editor";
}

export function Panel({ title, onClose, children, layout = "drawer" }: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        if (layout === "editor") event.preventDefault();
        onClose();
      }}
      className={"studio-panel " + layout}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-full max-h-[inherit] min-h-0 flex-col overflow-y-auto bg-zinc-900">
        <div className="flex shrink-0 items-center justify-between border-b border-ink/8 bg-zinc-900/90 px-4 py-2 backdrop-blur-md">
          <h2 className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            {title}
          </h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="action">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
