import { useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import type { EditorDraft } from "./backup.js";

interface ActiveDraft {
  data: EditorDraft;
  save?: () => boolean;
  discard: () => void;
}

interface DraftState {
  active?: ActiveDraft;
  continuation?: () => void;
  recoveryError: boolean;
}

export const useDraftStore = create<DraftState>(() => ({ recoveryError: false }));

// Register only the live editor, not React closures in persistence. Memoize data
// in the editor so status updates do not cause another checkpoint.
export function useEditorDraft(
  data: EditorDraft | undefined,
  discard: () => void,
  save?: () => boolean,
) {
  const callbacks = useRef({ discard, save });
  callbacks.current = { discard, save };
  useLayoutEffect(() => {
    if (!data) return;
    const active: ActiveDraft = {
      data,
      discard: () => callbacks.current.discard(),
      save: callbacks.current.save ? () => callbacks.current.save?.() ?? false : undefined,
    };
    useDraftStore.setState({ active });
    return () => {
      if (useDraftStore.getState().active === active) useDraftStore.setState({ active: undefined });
    };
  }, [data]);
}

export function guardDraft(next: () => void) {
  if (!useDraftStore.getState().active) return next();
  useDraftStore.setState({ continuation: next });
}

export function resolveLeave(choice: "stay" | "discard" | "save") {
  const { active, continuation } = useDraftStore.getState();
  useDraftStore.setState({ continuation: undefined });
  if (!continuation || choice === "stay") return;
  if (active) {
    if (choice === "save") {
      if (!active.save?.()) return;
    } else active.discard();
    useDraftStore.setState({ active: undefined });
  }
  continuation();
}
