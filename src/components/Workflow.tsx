"use client";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { layout, type Lane, type WHandoff, type WStatus, type Workflow as WorkflowData } from "@/lib/workflow-layout";
import type { Ticket } from "@/lib/store";

const LANES: { id: Lane; name: string; role: string; pix: number[] }[] = [
  { id: "you", name: "You", role: "Owner", pix: [1,1,1, 1,1,1, 1,1,1] },
  { id: "session", name: "Session", role: "Claude", pix: [0,0,0, 1,1,1, 1,1,1] },
  { id: "runner", name: "Runner", role: "ship-plan", pix: [1,0,1, 0,1,0, 1,0,1] },
  { id: "helpers", name: "Helpers", role: "One per step", pix: [1,1,1, 1,0,1, 1,1,1] },
];
const STATE: Record<string, string> = { handed: "Handed over", done: "Done", answered: "Answered", approved: "Approved", active: "Running", waiting: "Waiting for you", failed: "Failed", skipped: "Skipped", queued: "Queued" };
const MIN = 120, MAX = 560, DEFAULT = 230;
const laneOf = (l: Lane) => LANES.find((x) => x.id === l)!;
const hhmm = (at?: string, secs = false) => { const d = at ? new Date(at) : null; return d && !isNaN(+d) ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(secs ? { second: "2-digit" } : {}), hour12: false }) : "—"; };
const dur = (ms?: number) => ms == null ? "—" : ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))}s` : ms < 3600000 ? `${Math.round(ms / 60000)}m` : `${Math.floor(ms / 3600000)}h ${Math.round(ms % 3600000 / 60000)}m`;
const col = (l: Lane) => ({ "--c": `var(--${l})` }) as CSSProperties;

function Mark({ lane, busy }: { lane: Lane; busy?: boolean }) {
  return <span aria-hidden="true" className={`wf-mark${busy ? " busy" : ""}`} style={col(lane)}>{laneOf(lane).pix.map((on, i) => <i key={i} className={on ? "" : "off"} />)}</span>;
}
const Check = ({ size = 12, w = 2.4 }: { size?: number; w?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" stroke="currentColor"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const Chev = ({ cls = "", d = "M6 9l6 6 6-6" }) => <svg className={cls} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

/** The session's run as four swimlanes plus a handoff table. The Session page fetches `data`; this only draws it. */
export function Workflow({ data, err, pr, live }: { data: WorkflowData | null; err?: boolean; pr?: Ticket["pr"] | null; live: boolean }) {
  const [sel, setSel] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [split, setSplit] = useState(DEFAULT);
  const [shown, setShown] = useState<number | null>(null); // Replay: steps visible so far, null = all
  const [run, setRun] = useState(0);
  const drag = useRef<{ y: number; h: number } | null>(null), timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);

  if (err) return <div className="wf"><p className="wf-note">Couldn't load the workflow. It retries on its own while the session runs.</p></div>;
  if (!data) return <div className="wf"><p className="wf-note" role="status">Loading workflow…</p></div>;
  if (data.gone) return <div className="wf"><p className="wf-note">Claude no longer keeps this session's transcript (older than 30 days).</p></div>;
  if (!data.steps.length) return <div className="wf"><p className="wf-note">No steps yet. Submit the brief to start planning.</p></div>;

  const steps = shown == null ? data.steps : data.steps.slice(0, shown);
  const L = layout(steps), ids = new Set(steps.map((s) => s.id));
  const rows = data.handoffs.filter((h) => ids.has(h.step)).reverse();
  const byId = new Map(L.boxes.map((b) => [b.id, b]));
  const stepOf = (id: string) => steps.find((s) => s.id === id);
  const active = steps.some((s) => s.lane === "helpers" && s.status === "active");
  const first = data.steps[0], last = data.steps.at(-1)!;
  const total = first.at && last.at ? +new Date(last.at) + (last.durMs ?? 0) - +new Date(first.at) : undefined;
  const clamp = (h: number) => Math.max(MIN, Math.min(MAX, h));
  const pick = (id: string) => { setSel(sel === id ? null : id); if (rows.some((h) => h.step === id)) setOpenRow(id); };

  const replay = () => {
    clearInterval(timer.current); setShown(0); setSel(null); setOpenRow(null); setRun((r) => r + 1);
    timer.current = setInterval(() => setShown((n) => { if ((n ?? 0) + 1 >= data.steps.length) { clearInterval(timer.current); return null; } return (n ?? 0) + 1; }), 420);
  };
  const dividerKey = (e: KeyboardEvent) => {
    const d = e.shiftKey ? 64 : 16;
    const h = e.key === "ArrowUp" ? split - d : e.key === "ArrowDown" ? split + d : e.key === "Home" ? MIN : e.key === "End" ? MAX : null;
    if (h == null) return;
    e.preventDefault(); setSplit(clamp(h));
  };
  const rowKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const w = e.currentTarget.parentElement!, sib = e.key === "ArrowDown" ? w.nextElementSibling : w.previousElementSibling;
    sib?.querySelector<HTMLButtonElement>("button.wf-row")?.focus();
  };

  const sn = sel ? stepOf(sel) : undefined, sb = sel ? byId.get(sel) : undefined;
  const cardLeft = sb ? Math.max(4, Math.min(sb.x, L.width - 284)) : 0;
  const head = [
    data.tier && `Tier ${data.tier}`, data.loop && `${data.loop} loop`,
    data.planned != null && `${data.finished ?? 0} of ${data.planned} steps`, total != null && total >= 0 && dur(total),
  ].filter(Boolean).join(" · ");

  return (
    <div className="wf" onKeyDown={(e) => { if (e.key === "Escape" && sel) { e.stopPropagation(); setSel(null); } }}>
      <div className="wf-head">
        <span>{head}{head && pr ? " · " : ""}{pr && <a href={pr.url} target="_blank" rel="noreferrer">PR #{pr.number}</a>}{live && <b role="status"> · Live</b>}</span>
        <span className="sp" />
        <button type="button" className="wf-btn" onClick={replay} disabled={shown != null}>{shown != null ? "Replaying" : "Replay"}</button>
      </div>
      <section aria-label="Workflow lanes" className="wf-top" style={{ height: split }} tabIndex={0}>
        <div className="wf-inner">
          <div className="wf-lanes">{LANES.map((l) => <div key={l.id} className="wf-lane"><Mark lane={l.id} busy={l.id === "helpers" && active} /><span><span>{l.name}</span><small>{l.role}</small></span></div>)}</div>
          <div className="wf-canvas" key={run} style={{ width: L.width, height: L.height }}>
            {LANES.slice(1).map((l, i) => <div key={l.id} aria-hidden="true" className="wf-rule" style={{ top: (i + 1) * 50 }} />)}
            {L.edges.map((e, i) => {
              const c = col(e.lane), delay = shown != null ? 0 : 120 + i * 70;
              return (
                <svg key={e.to} aria-hidden="true" className="wf-svg" width={L.width} height={L.height} style={c}>
                  <path d={e.d} pathLength={1} className={`wf-edge ${e.state}${e.state === "next" ? "" : " draw"}`} style={{ animationDelay: `${delay}ms` }} />
                  {e.state === "live" && [1, 2, 3, 4, 5, 6].map((k) => <path key={k} d={e.d} pathLength={100} className="wf-comet" style={{ strokeDasharray: `${k * 4} 1000`, "--from": k * 4, "--to": k * 4 - 130 } as CSSProperties} />)}
                  <path d={e.head} className="wf-knock" style={{ animationDelay: `${shown != null ? 0 : 520 + i * 70}ms` }} />
                  <path d={e.head} className={`wf-head-path ${e.state}`} style={{ animationDelay: `${shown != null ? 0 : 520 + i * 70}ms` }} />
                  <circle cx={e.sx} cy={e.sy} r={3} className={`wf-port ${e.state}`} style={{ animationDelay: `${delay}ms` }} />
                </svg>
              );
            })}
            {L.boxes.map((b, i) => {
              const s = b.step, open = sel === s.id, pos = { left: b.x, top: b.y + b.h / 2, ...col(s.lane), animationDelay: `${shown != null ? 0 : 80 + i * 70}ms` };
              const aria = `${laneOf(s.lane).name}: ${s.label}, ${STATE[s.status]}`;
              const cls = `wf-node ${s.status}`;
              const common = { type: "button" as const, "aria-label": aria, "aria-expanded": open, onClick: () => pick(s.id), style: pos };
              if (s.kind === "task") return (
                <button key={s.id} {...common} className={`${cls} wf-task ${s.status}${open ? " open" : ""}`}>
                  <span>
                    {s.status === "done" && <Check />}{s.status === "failed" && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>}
                    {s.status === "active" && <span aria-hidden="true" className="wf-busy">{Array.from({ length: 9 }, (_, k) => <i key={k} />)}</span>}
                    {s.label}
                  </span>
                </button>
              );
              if (s.kind === "gate") return (
                <button key={s.id} {...common} className={`${cls} wf-gate ${s.status}${open ? " open" : ""}`}>
                  <span className="dia" /><Check size={10} w={3} /><span className="tag">{s.label}</span>
                </button>
              );
              return <button key={s.id} {...common} className={`${cls} wf-event ${s.kind} ${s.status}`}><i /></button>;
            })}
            {sn && sb && (
              <div role="dialog" aria-label={sn.label} className="wf-card" style={{ left: cardLeft, ...(sn.lane === "you" || sn.lane === "session" ? { top: sb.y + sb.h + 8 } : { bottom: L.height - sb.y + 8 }) }}>
                <div className="top"><Mark lane={sn.lane} /><b>{laneOf(sn.lane).name}</b><span className="muted">{hhmm(sn.at)}</span>
                  <button type="button" className="x" aria-label="Close" onClick={() => setSel(null)}><Chev d="M6 6l12 12M18 6L6 18" /></button></div>
                <h3>{sn.label}</h3>
                <p>{sn.output || "No excerpt recorded."}</p>
                <div className="wf-chips"><span className={sn.status}>{STATE[sn.status]}</span>{sn.model && <span>{sn.model}</span>}{sn.durMs != null && <span>{dur(sn.durMs)}</span>}{!!sn.nested && <span>+{sn.nested} sub-helpers</span>}</div>
              </div>
            )}
          </div>
        </div>
      </section>
      <div className="wf-split">
        <button type="button" className="wf-grip" aria-label="Resize lanes and handoffs. Up and Down change the room, Shift for bigger steps, Home and End jump, double-click resets."
          onPointerDown={(e) => { drag.current = { y: e.clientY, h: split }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => { if (drag.current) setSplit(clamp(drag.current.h + e.clientY - drag.current.y)); }}
          onPointerUp={() => { drag.current = null; }} onKeyDown={dividerKey} onDoubleClick={() => setSplit(DEFAULT)} />
        <div className="wf-table" role="group" aria-label="Handoffs, newest first">
          <div className="wf-row wf-th" aria-hidden="true"><span>From</span><span>To</span><span className="c-what">What changed hands</span><span className="c-state">State</span><span style={{ textAlign: "right" }}>At</span></div>
          {rows.map((h) => <Row key={h.step} h={h} open={openRow === h.step} hl={sel === h.step} onToggle={() => { const o = openRow === h.step; setOpenRow(o ? null : h.step); if (!o) setSel(h.step); }} onKey={rowKey} name={stepOf(h.step)?.label} />)}
        </div>
      </div>
    </div>
  );
}

function Row({ h, open, hl, onToggle, onKey, name }: { h: WHandoff; open: boolean; hl: boolean; onToggle: () => void; onKey: (e: KeyboardEvent<HTMLButtonElement>) => void; name?: string }) {
  const to = h.to === "helpers" ? name ?? h.toName : h.to === "session" && h.toName ? h.toName : laneOf(h.to).name;
  const who = (l: Lane, n: string) => <span className="wf-from"><Mark lane={l} /><span>{n}</span></span>;
  const tookState = h.state === "active" ? "active" : h.state === "failed" ? "failed" : "done";
  return (
    <div className={`wf-item${open ? " open" : ""}${hl ? " hl" : ""}`}>
      <button type="button" className="wf-row" aria-expanded={open} onClick={onToggle} onKeyDown={onKey}>
        {who(h.from, laneOf(h.from).name)}
        <span className="wf-from"><Chev d="M9 6l6 6-6 6" /><Mark lane={h.to} /><span>{to}</span></span>
        <span className="wf-what c-what">{h.what}</span>
        <span className="c-state"><span className={`wf-badge ${h.state === "approved" || h.state === "answered" || h.state === "handed" ? "" : h.state}`}>{STATE[h.state]}</span></span>
        <span className="wf-time">{hhmm(h.at)}<Chev cls="wf-chev" /></span>
      </button>
      {open && (
        <div style={{ paddingBottom: 8 }}>
          {[{ l: h.from, n: laneOf(h.from).name, did: h.gave || h.what, st: "handed", t: hhmm(h.at) },
            { l: h.to, n: to, did: h.took || (h.state === "active" ? "Working on it" : "—"), st: tookState, t: h.state === "active" ? "now" : hhmm(h.at) }]
            .map((s, i) => <div key={i} className="wf-row wf-sub">{who(s.l, s.n)}<span className="did"><b>{s.did}</b></span><span className="c-state"><span className={`wf-badge ${s.st === "handed" ? "" : s.st}`}>{STATE[s.st]}</span></span><span style={{ textAlign: "right", color: "var(--muted)" }}>{s.t}</span></div>)}
        </div>
      )}
    </div>
  );
}
