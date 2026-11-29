"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function useHomeShortcuts({ select, advance, selected, sessionRef, sync, syncing, viewer }: {
  select(slot: number): void; advance(): void; selected?: number; sessionRef?: string; sync(): Promise<void>; syncing: boolean; viewer: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey
        || document.querySelector(".scrim") || target?.closest("input,textarea,select,[contenteditable],.xterm,[role=dialog]")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        select(Number(e.key));
        return;
      }
      if (e.metaKey || e.ctrlKey) return;
      const control = target?.closest("button,a,[role=button],[role=tab]");
      const selectedCell = control?.getAttribute("data-home-slot") === String(selected);
      if (e.key === "Enter" && !e.shiftKey && sessionRef && (!control || selectedCell)) {
        e.preventDefault();
        router.push(`/sessions/${encodeURIComponent(sessionRef)}`);
      } else if (e.key === "n") advance();
      else if (e.key.toLowerCase() === "s" && !syncing && !viewer) void sync();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [select, advance, selected, sessionRef, sync, syncing, viewer, router]);
}
