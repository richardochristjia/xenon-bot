"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function useHomeShortcuts({ select, advance, sessionRef, sync, syncing }: {
  select(slot: number): void; advance(): void; sessionRef?: string; sync(): Promise<void>; syncing: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey
        || target?.closest("input,textarea,select,[contenteditable],.xterm,[role=dialog]")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        select(Number(e.key));
        return;
      }
      if (e.metaKey || e.ctrlKey) return;
      if (e.key === "Enter" && !e.shiftKey && sessionRef && !target?.closest("button,a,[role=button],[role=tab]") ) {
        e.preventDefault();
        router.push(`/sessions/${encodeURIComponent(sessionRef)}`);
      } else if (e.key === "n") advance();
      else if (e.key.toLowerCase() === "s" && !syncing) void sync();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [select, advance, sessionRef, sync, syncing, router]);
}
