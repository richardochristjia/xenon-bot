"use client";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { isDrag, historyGroup, historyTime, nearBottom, placeLauncher, stepLabel, stepLine, stepSummary, type Side } from "@/lib/ask-place";
import { useXenon } from "@/lib/store";

const SIZE = 76, MAX_Q = 2000, POS_KEY = "xenon.ask.pos", GREET_KEY = "xenon.ask.greeted";
const EXAMPLES = ["Where is routing set up?", "How do API errors reach the UI?", "Which screens use the payroll table?"];

interface Turn { q: string; a: string; blocked: number; steps: { name: string; path: string }[]; stopped?: boolean }
type Notice = { kind: "busy" | "limit" | "gone" | "fail"; text: string };
type Mode = "closed" | "panel" | "full";
interface Row { id: string; project: string; title: string; updatedAt: string }
const GONE_NOTICE: Notice = { kind: "gone", text: "This conversation can't be continued. Start a new thread to keep asking." };

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode: position and greeting just reset */ } },
};

const abs = (s: CSSProperties): CSSProperties => ({ position: "absolute", ...s });
const NAVY = "#1E2B47", CUP = { background: NAVY, boxShadow: "inset 0 0 0 2px #3B4E78" };

/** The Xe robot with a headset, drawn in a 96 box and scaled to `size`. */
export function AskAgent({ size = 96, blink = false }: { size?: number; blink?: boolean }) {
  const eye = (left: number) => <i className={blink ? "ask-blink" : undefined} style={abs({ left, top: 30, width: 10, height: 4, borderRadius: 2, background: "#BFDBFE" })} />;
  return (
    <span aria-hidden="true" style={{ display: "block", position: "relative", width: size, height: size, flex: "none" }}>
      <span style={abs({ left: 0, top: 0, width: 96, height: 96, transform: `scale(${size / 96})`, transformOrigin: "0 0" })}>
        <span style={abs({ inset: 0, transform: "translateY(2px)" })}>
          <i style={abs({ left: 34, top: 66, width: 28, height: 24, background: "#BFDBFE", clipPath: "polygon(0 0,100% 0,50% 100%)" })} />
          <i style={abs({ left: 41, top: 66, width: 14, height: 13, background: "#FFF", clipPath: "polygon(0 0,100% 0,50% 100%)" })} />
          <i style={abs({ left: 14, top: 44, width: 14, height: 22, borderRadius: "10px 2px 2px 10px", background: "#2F78E0", transform: "skewY(20deg)" })} />
          <i style={abs({ left: 68, top: 44, width: 14, height: 22, borderRadius: "2px 10px 10px 2px", background: "#2F78E0", transform: "skewY(-20deg)" })} />
          <i style={abs({ left: 24, top: 8, width: 48, height: 62, borderRadius: "24px 24px 18px 18px", background: "#60A5FA", boxShadow: "inset -7px -7px 0 #2F78E0" })} />
          <i style={abs({ left: 28, top: 22, width: 40, height: 24, borderRadius: 12, background: "#0F1B33" })} />
          <i style={abs({ left: 31, top: 13, width: 12, height: 5, borderRadius: 3, background: "#BFDBFE", transform: "rotate(-18deg)" })} />
          <i style={abs({ left: 36, top: 53, width: 24, height: 10, borderRadius: 3, background: "#2569CF", color: "#FFF", font: "800 7px/10px Inter, system-ui, sans-serif", textAlign: "center" })}>Xe</i>
          {eye(36)}{eye(51)}
          <i style={abs({ left: 20, top: 2, width: 56, height: 34, boxSizing: "border-box", border: `4px solid ${NAVY}`, borderBottomColor: "transparent", borderRadius: "28px 28px 0 0" })} />
          <i style={abs({ left: 17, top: 26, width: 10, height: 20, borderRadius: 5, ...CUP })} />
          <i style={abs({ left: 69, top: 26, width: 10, height: 20, borderRadius: 5, ...CUP })} />
          <i style={abs({ left: 56, top: 38, width: 18, height: 12, boxSizing: "border-box", border: "3px solid transparent", borderBottomColor: NAVY, borderRightColor: NAVY, borderRadius: "0 0 10px 0" })} />
          <i style={abs({ left: 50, top: 46, width: 9, height: 7, borderRadius: 4, ...CUP })} />
        </span>
      </span>
    </span>
  );
}

const Ico = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const I = { plus: "M12 5v14M5 12h14", full: "M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6", exit: "M9 4v5H4M15 20v-5h5M9 9L4 4M15 15l5 5", min: "M6 9l6 6 6-6", lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z", list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5", file: "M14 3H6v18h12V7zM14 3v4h4", right: "M9 6l6 6-6 6", history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2", back: "M15 6l-6 6 6 6", down: "M12 5v14M5 12l7 7 7-7" };
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const Dots = ({ trail = false }: { trail?: boolean }) => <span className={`ask-dots${trail ? " trail" : ""}`} aria-hidden="true"><i /><i /><i /></span>;

/** Plain text with file:line citations drawn as chips. */
function Cited({ text }: { text: string }) {
  const parts = text.split(/([\w@./[\]-]+\.\w+:\d+(?:-\d+)?)/);
  return <>{parts.map((p, i) => (i % 2 ? <code key={i} className="ask-cite mono">{p}</code> : <Fragment key={i}>{p}</Fragment>))}</>;
}

export function AskWidget() {
  const { state } = useXenon(), projects = state.projects;
  const [mode, setMode] = useState<Mode>("closed"), modeRef = useRef<Mode>("closed");
  const [project, setProject] = useState(""), [threadId, setThreadId] = useState<string>();
  const [turns, setTurns] = useState<Turn[]>([]), [input, setInput] = useState(""), [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(""), [ready, setReady] = useState(""), [notice, setNotice] = useState<Notice | null>(null), [unread, setUnread] = useState(false);
  const [pos, setPos] = useState<{ side: Side; bottom: number }>({ side: "right", bottom: 24 }), [free, setFree] = useState<{ x: number; y: number } | null>(null);
  const [openSteps, setOpenSteps] = useState<Set<number>>(new Set()), [jump, setJump] = useState(false), follow = useRef(true);
  const [view, setView] = useState<"chat" | "history">("chat"), [history, setHistory] = useState<Row[] | null>(null), [historyError, setHistoryError] = useState("");
  const [greeted, setGreeted] = useState(true), [vp, setVp] = useState({ w: 1280, h: 800 });
  const abort = useRef<AbortController | null>(null), box = useRef<HTMLTextAreaElement>(null), log = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null), wasDrag = useRef(false);
  const proj = project || projects[0]?.planeLabel || "";
  const setModeBoth = (m: Mode) => { modeRef.current = m; setMode(m); };

  useEffect(() => {
    try {
      const p = JSON.parse(store.get(POS_KEY) ?? "null");
      if ((p?.side === "left" || p?.side === "right") && typeof p.bottom === "number") setPos(p);
    } catch { /* keep the default position */ }
    setGreeted(store.get(GREET_KEY) === "1");
    const fit = () => setVp({ w: innerWidth, h: innerHeight });
    fit(); addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  useEffect(() => { if (mode !== "closed" && view === "chat") box.current?.focus(); }, [mode, view]);
  useEffect(() => {
    if (follow.current) log.current?.scrollTo({ top: log.current.scrollHeight });
    else setJump(true);
  }, [turns, notice, view]);

  const greet = () => { setGreeted(true); store.set(GREET_KEY, "1"); };
  const open = () => { greet(); setUnread(false); setModeBoth("panel"); };
  const reset = (p = proj) => { abort.current?.abort(); setTurns([]); setThreadId(undefined); setNotice(null); setBusy(false); setStatus(""); setReady(""); setInput(""); setProject(p); setOpenSteps(new Set()); setJump(false); follow.current = true; setView("chat"); };

  // keep the saved offset on screen when the window gets smaller
  const bottom = placeLauncher({ x: pos.side === "left" ? 0 : vp.w, y: vp.h - pos.bottom - SIZE / 2 }, vp, SIZE).bottom;

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.parentElement!.getBoundingClientRect();
    press.current = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const s = press.current; if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.moved || isDrag(dx, dy)) { s.moved = true; setFree({ x: s.left + dx, y: s.top + dy }); }
  };
  const up = () => {
    const s = press.current; press.current = null;
    if (!s?.moved || !free) return setFree(null);
    wasDrag.current = true; // swallow the click that follows this pointerup
    const next = placeLauncher({ x: free.x + SIZE / 2, y: free.y + SIZE / 2 }, vp, SIZE);
    setPos(next); setFree(null); store.set(POS_KEY, JSON.stringify(next));
  };
  const click = () => { if (wasDrag.current) { wasDrag.current = false; return; } open(); };

  const loadHistory = async () => {
    setHistory(null); setHistoryError("");
    try {
      const res = await fetch("/api/ask/threads");
      if (!res.ok) throw new Error(String(res.status));
      setHistory((await res.json()).threads);
    } catch { setHistory([]); setHistoryError("Couldn't load your threads. Try again."); }
  };
  const openHistory = () => { setView("history"); void loadHistory(); };
  const backToChat = () => { follow.current = true; setView("chat"); };
  const reopen = async (id: string) => {
    try {
      const res = await fetch(`/api/ask/threads/${encodeURIComponent(id)}`);
      if (res.status === 404) { await loadHistory(); setHistoryError("This thread is no longer available."); return; }
      if (!res.ok) throw new Error(String(res.status));
      const t = await res.json();
      abort.current?.abort();
      setTurns(t.turns); setThreadId(t.id); setProject(t.project); setNotice(t.gone ? GONE_NOTICE : null);
      setInput(""); setStatus(""); setReady(""); setOpenSteps(new Set()); setJump(false); follow.current = true; setView("chat");
    } catch { setHistoryError("Couldn't open this thread. Try again."); }
  };

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy || q.length > MAX_Q) return;
    const ac = new AbortController(); abort.current = ac;
    setNotice(null); setInput(""); setReady(""); setBusy(true); follow.current = true; setTurns((t) => [...t, { q, a: "", blocked: 0, steps: [] }]);
    const upd = (f: (t: Turn) => Turn) => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? f(t) : t)));
    const drop = (n: Notice, keepQuestion = true) => { setTurns((ts) => ts.slice(0, -1)); if (keepQuestion) setInput(q); setNotice(n); };
    try {
      const res = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: proj, question: q, threadId }), signal: ac.signal });
      if (!res.ok || !res.body) {
        const b = await res.json().catch(() => ({}));
        if (res.status === 429) drop({ kind: "busy", text: "Two answers are already running. Try again in a moment." });
        else if (res.status === 410) drop(GONE_NOTICE, false);
        else drop({ kind: "fail", text: b.message ?? "Xenon could not answer. Try again." });
        return;
      }
      const rd = res.body.getReader(), dec = new TextDecoder();
      let buf = "";
      const handle = (ev: { type: string; id?: string; text?: string; name?: string; path?: string; code?: string; message?: string }) => {
        if (ev.type === "thread" && ev.id) setThreadId(ev.id);
        else if (ev.type === "text") { setStatus(""); upd((t) => ({ ...t, a: t.a + ev.text })); }
        else if (ev.type === "tool") { setStatus(stepLabel(ev.name ?? "", ev.path ?? "")); upd((t) => ({ ...t, steps: [...t.steps, { name: ev.name ?? "", path: ev.path ?? "" }] })); }
        else if (ev.type === "blocked") upd((t) => ({ ...t, blocked: t.blocked + 1 }));
        else if (ev.type === "done") { setStatus(""); setReady("Answer ready"); if (modeRef.current === "closed") setUnread(true); }
        else if (ev.type === "error" && ev.code === "thread_gone") { setStatus(""); setTurns((ts) => ts.slice(0, -1)); setNotice(GONE_NOTICE); }
        else if (ev.type === "error") { setStatus(""); setNotice({ kind: ev.code === "usage_limit" ? "limit" : "fail", text: ev.message ?? "Xenon could not answer." }); }
      };
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop() ?? "";
        for (const l of lines) { try { if (l) handle(JSON.parse(l)); } catch { /* skip a torn line */ } }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") upd((t) => ({ ...t, stopped: true }));
      else setNotice({ kind: "fail", text: "Couldn't reach Xenon. Try again." });
    } finally { setBusy(false); setStatus(""); }
  };

  const onKey = (e: KeyboardEvent<HTMLElement>) => { if (e.key === "Escape" && mode === "full") { e.stopPropagation(); setModeBoth("panel"); } };
  const onBox = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); }
  };

  if (!projects.length) return null;
  const full = mode === "full", panelBottom = Math.max(24, Math.min(bottom, vp.h - 620 - 24));
  const dock: CSSProperties = free ? { left: free.x, top: free.y, right: "auto", bottom: "auto" } : ({ "--ask-b": `${bottom}px` } as CSSProperties);
  const hasTurns = turns.length > 0, gone = notice?.kind === "gone";
  const toTop = () => { const el = log.current; if (!el) return; follow.current = true; setJump(false); el.scrollTo({ top: el.scrollHeight, behavior: reduced() ? "auto" : "smooth" }); };
  const iconBtn = (label: string, d: string, onClick: () => void, extra = ""): ReactNode => (
    <button type="button" className={`ask-ib ${extra}`} aria-label={label} title={label} onClick={onClick}><Ico d={d} /></button>
  );

  return (
    <>
      {mode === "closed" && (
        <div className={`ask-dock ${pos.side}${free ? " dragging" : ""}`} style={dock}>
          {!greeted && !free && (
            <div className="ask-greet">
              <button type="button" className="ask-x" aria-label="Dismiss greeting" onClick={greet}>×</button>
              <b>Hi, I&apos;m Xenon</b>
              <span>Ask me how any project&apos;s code works. I only read, never change.</span>
            </div>
          )}
          <span className="ask-halo" aria-hidden="true" />
          <button type="button" className="ask-launch" aria-label={unread ? "Ask Xenon: 1 new answer" : "Ask Xenon about the code"}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click}>
            <AskAgent size={58} blink />
            <i className="ask-dot" />
            {unread && <span className="ask-badge" aria-hidden="true">1</span>}
          </button>
        </div>
      )}
      {mode !== "closed" && (
        <section className={`ask-panel ${pos.side}${full ? " full" : ""}`} aria-label="Ask about the code" onKeyDown={onKey}
          style={{ "--ask-pb": `${panelBottom}px`, "--ask-ph": `${Math.min(620, vp.h - 48)}px` } as CSSProperties}>
          <div className="ask-sheet-grip" aria-hidden="true" />
          {view === "history" ? (
            <header className="ask-head">
              {iconBtn("Back to chat", I.back, backToChat)}
              <h2>History</h2>
              <button type="button" className="btn small" onClick={() => reset()}><Ico d={I.plus} size={14} /> New thread</button>
              {iconBtn("Minimize", I.min, () => setModeBoth("closed"))}
            </header>
          ) : (
          <header className="ask-head">
            <span className="ask-ring"><AskAgent size={full ? 34 : 28} /></span>
            <div className="ask-title"><b>{full ? "Ask Xenon" : "Xenon"}</b>{full && <span className="muted">Read-only · answers from origin/development · secret values are never shown</span>}</div>
            <select aria-label="Project" value={proj} onChange={(e) => reset(e.target.value)}>
              {projects.map((p) => <option key={p.planeLabel} value={p.planeLabel}>{p.planeLabel}</option>)}
            </select>
            <button type="button" className="ask-ib" aria-label="History" title={busy ? "History (available when the answer finishes)" : "History"} disabled={busy} onClick={openHistory}><Ico d={I.history} /></button>
            {iconBtn("New thread", I.plus, () => reset())}
            {iconBtn(full ? "Exit full screen" : "Full screen", full ? I.exit : I.full, () => setModeBoth(full ? "panel" : "full"), "ask-fullbtn")}
            {full && <kbd>Esc</kbd>}
            {iconBtn("Minimize", I.min, () => setModeBoth("closed"))}
          </header>
          )}
          <div className="ask-bodywrap">
          {view === "history" ? (
            <div className="ask-hist">
              {historyError && (
                <div className="ask-note bad" role="alert"><span>{historyError}</span>{history?.length === 0 && <button type="button" className="btn small" onClick={() => void loadHistory()}>Retry</button>}</div>
              )}
              {history === null ? <p className="muted">Loading…</p> : history.length === 0 ? (!historyError && (
                <div className="ask-hempty">
                  <Ico d={I.history} size={28} />
                  <b>No past threads yet</b>
                  <span className="muted">Your questions show up here, so you can pick one up again later. Threads are kept for 30 days.</span>
                  <button type="button" className="btn amber" onClick={backToChat}>Ask a question</button>
                </div>
              )) : (
                <>
                  {(["Today", "This week", "Older"] as const).map((g) => {
                    const now = new Date(), rows = history.filter((h) => historyGroup(h.updatedAt, now) === g);
                    return rows.length > 0 && (
                      <div key={g} className="ask-hgroup">
                        <div className="ask-hlabel">{g}</div>
                        {rows.map((h) => (
                          <button key={h.id} type="button" className={`ask-hrow${h.id === threadId ? " current" : ""}`} aria-current={h.id === threadId ? "true" : undefined} onClick={() => void reopen(h.id)}>
                            <span className="ask-htitle">{h.title}</span>
                            <span className="muted">{h.project} · {historyTime(h.updatedAt, now)}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                  <p className="muted ask-hnote">Only you can see your threads. They&apos;re kept for 30 days.</p>
                </>
              )}
            </div>
          ) : (
          <div className="ask-body" ref={log} onScroll={(e) => { const near = nearBottom(e.currentTarget); follow.current = near; if (near) setJump(false); }}>
            {!hasTurns && !gone && (
              <div className="ask-empty">
                <b>Ask how {proj} works</b>
                {EXAMPLES.map((x) => <button key={x} type="button" className="ask-ex" disabled={busy} onClick={() => void send(x)}>{x}</button>)}
              </div>
            )}
            {turns.map((t, i) => {
              const last = i === turns.length - 1, running = busy && last, open = openSteps.has(i);
              return (
              <div key={i} className="ask-turn">
                <div className="ask-q">{t.q}</div>
                {running && !t.a && (
                  <div className="ask-think" role="status">
                    <span className="ask-think-face"><AskAgent size={26} blink /></span>
                    <span className="ask-think-text"><Dots /><span className="ask-think-step">{status || "Thinking…"}</span></span>
                  </div>
                )}
                {t.blocked > 0 && <div className="ask-blocked"><Ico d={I.lock} size={13} />Blocked {t.blocked} read{t.blocked > 1 ? "s" : ""} outside the repo</div>}
                {!running && t.steps.length > 0 && (
                  <>
                    <button type="button" className="ask-steps" aria-expanded={open}
                      onClick={() => setOpenSteps((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; })}>
                      <Ico d={I.list} size={14} /><span>{stepSummary(t.steps)}</span><span className="ask-chev"><Ico d={I.right} size={12} /></span>
                    </button>
                    {open && (
                      <ol className="ask-steplist">
                        {t.steps.map((s, k) => { const l = stepLine(s); return (
                          <li key={k}><Ico d={s.name === "Read" ? I.file : I.search} size={14} /><span className="muted">{l.verb}</span> <span className="mono">{l.what}</span></li>
                        ); })}
                      </ol>
                    )}
                  </>
                )}
                {t.a && <div className="ask-a"><Cited text={t.a} />{running && <Dots trail />}</div>}
                {t.stopped && <div className="ask-stopped">Stopped. The answer above is incomplete.</div>}
              </div>
              );
            })}
            {notice && (
              <div className={`ask-note ${notice.kind === "busy" ? "warn" : notice.kind === "gone" ? "info" : "bad"}`} role="alert">
                <span>{notice.text}</span>
                {notice.kind === "busy" && <button type="button" className="btn small" onClick={() => void send(input)}>Retry</button>}
                {gone && <button type="button" className="btn amber small" onClick={() => reset()}>New thread</button>}
              </div>
            )}
            <span className="sr" role="status">{ready}</span>
          </div>
          )}
          {view === "chat" && jump && <button type="button" className="ask-jump" onClick={toTop}><Ico d={I.down} size={14} />Jump to latest</button>}
          </div>
          {view === "chat" && <footer className="ask-foot">
            <textarea ref={box} rows={2} maxLength={MAX_Q} value={input} disabled={gone} aria-label="Question"
              placeholder={hasTurns ? "Ask a follow-up" : `Ask about ${proj}`} onChange={(e) => setInput(e.target.value)} onKeyDown={onBox} />
            <div className="ask-row">
              <span className="muted">↵ send · ⇧↵ new line</span>
              <span className="muted mono">{input.length} / {MAX_Q}</span>
              {busy
                ? <button type="button" className="btn" onClick={() => abort.current?.abort()}>Stop</button>
                : <button type="button" className="btn amber" disabled={!input.trim() || gone} onClick={() => void send(input)}>Send</button>}
            </div>
          </footer>}
        </section>
      )}
    </>
  );
}
