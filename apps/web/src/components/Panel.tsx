import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

interface PanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  layout?: "drawer" | "picker" | "confirm" | "sheet" | "editor" | "modal";
  /** Marks the dialog as a pixel editor so global history shortcuts defer to it. */
  dataPixelEditor?: boolean;
}

export function Panel({
  title,
  onClose,
  children,
  layout = "drawer",
  dataPixelEditor,
}: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer convenience; keyboard users close via Esc or the close button.
    <dialog
      ref={ref}
      aria-label={title}
      data-pixel-editor={dataPixelEditor ? "" : undefined}
      onCancel={(event) => {
        if (layout === "editor") event.preventDefault();
        onClose();
      }}
      className={`studio-panel ${layout}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-full max-h-[inherit] min-h-0 flex-col overflow-y-auto bg-zinc-900">
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-2">
          <h2 className="font-semibold">{title}</h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="action">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
