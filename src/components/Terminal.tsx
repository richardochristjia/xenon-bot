"use client";
import { useEffect, useRef, useState } from "react";

/** One xterm bound to /ws/terminal/:sid. The server replays scrollback on every (re)connect. */
export function Terminal({ sid, live, visible, focusKey }: { sid: string; live: boolean; visible: boolean; focusKey?: unknown }) {
  const box = useRef<HTMLDivElement>(null), fit = useRef<() => void>(() => {}), term = useRef<{ focus(): void } | null>(null);
  const [note, setNote] = useState<string | null>("Connecting…"), [dims, setDims] = useState("");

  useEffect(() => {
    if (!live || !box.current) { setNote(null); return; }
    let closed = false, ws: WebSocket | undefined, retry: ReturnType<typeof setTimeout>, ro: ResizeObserver | undefined, t: any;
    (async () => {
      const [{ Terminal: XTerm }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (closed || !box.current) return;
      t = new XTerm({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 12, lineHeight: 1.0, scrollback: 10000, cursorBlink: true, theme: { background: "#0D1015", foreground: "#C9D1DB" } });
      const f = new FitAddon();
      t.loadAddon(f); t.open(box.current); term.current = t;
      const send = (m: string) => ws?.readyState === WebSocket.OPEN && ws.send(m);
      fit.current = () => { if (!box.current?.offsetWidth) return; try { f.fit(); setDims(`${t.cols}×${t.rows}`); send(JSON.stringify({ type: "resize", cols: t.cols, rows: t.rows })); } catch { /* hidden */ } };
      t.onData((d: string) => send(d));
      ro = new ResizeObserver(() => fit.current()); ro.observe(box.current);
      const open = () => {
        ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/terminal/${sid}`);
        let lines = 0, replaying = true;
        ws.onopen = () => {
          t.reset(); setNote("Reconnecting… Restoring terminal history"); fit.current();
          setTimeout(() => { replaying = false; setNote(`Reattached · ${lines.toLocaleString()} lines restored`); setTimeout(() => setNote(null), 3000); }, 500);
        };
        ws.onmessage = (m) => { const d = String(m.data); if (replaying) lines += d.split("\n").length - 1; t.write(d); };
        ws.onclose = () => { if (!closed) { setNote("Reconnecting… Restoring terminal history"); retry = setTimeout(open, 2000); } };
      };
      open();
    })();
    return () => { closed = true; clearTimeout(retry); ro?.disconnect(); ws?.close(); t?.dispose(); };
  }, [sid, live]);

  // a pane shown after being hidden has no size until now
  useEffect(() => { if (visible) { fit.current(); term.current?.focus(); } }, [visible, focusKey]);

  return (
    <div className="termwrap" hidden={!visible}>
      <div className="termbar mono"><span>claude · session {sid}</span><span>{dims}</span></div>
      <div className="term" ref={box} role="region" aria-label={`Terminal ${sid}`} />
      {note && live && <div className="termnote" role="status">{note}</div>}
    </div>
  );
}
