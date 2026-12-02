"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { applyEvent, layout, route, toolKey, visible, type Box, type GCall, type GEvent, type GNode, type Graph } from "@/lib/graph-layout";
import { Avatar, AGENTS, type AgentId } from "@/components/Avatar";

/*
 * Class and data-attribute contract for the CSS and motion pass (all `.ag*` styles live in globals.css).
 * Nodes and links must render fully without animation; every animation is an enhancement (reduced motion = none).
 *
 *   .ag[data-live=true|false][data-waiting][data-narrow][data-empty]   root; data-live=false is the ended, dimmed state
 *   .ag-bar  .ag-chip[data-kind=failed|needs]  .ag-legend  .ag-note[role]  .ag-retry   header and states
 *   .ag-stage   W x H box scaled by --ag-scale, holds .ag-links (svg) and .ag-nodes
 *   path.ag-link[data-kind=agent|tool|you][data-state][data-dim][data-leaving][data-flash=0|1]  style --w (px, 1.25..4); pathLength=1 so dash-draw works on mount
 *   .ag-streak[data-dir=out|back][data-ok=true|false]   style offset-path: path(...); removed after 900 ms
 *   button.ag-node[data-kind=lead|agent|tool|you][data-state=working|done|failed|waiting|idle][data-model=opus|sonnet|haiku|other]
 *                 [data-sel][data-dim][data-leaving][data-ripple=0|1][data-bump=0|1]   mounted = pop-in; data-leaving = shrink-out (420 ms)
 *     children: .ag-ring (the avatar/circle, spinning arc lives on [data-state=working]), .ag-name, .ag-sub, .ag-badge (tool count), .ag-fail (failed chip)
 *   .ag-card[data-dock=bottom|top]  with .ag-x  .ag-calls li   .ag-vh   visually hidden list (needs .ag-vh clip styles)
 * data-ripple / data-bump alternate 0/1 on every new streak arrival so the keyframes restart.
 */
const hms = (at?: string) => { const d = at ? new Date(at) : null; return d && !isNaN(+d) ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "—"; };
const ago = (at: string | undefined, now: number) => { const s = Math.max(0, Math.round((now - Date.parse(at ?? "")) / 1000)); return isNaN(s) ? "" : s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`; };
const modelOf = (m?: string) => (m ? (/opus/i.test(m) ? "opus" : /sonnet/i.test(m) ? "sonnet" : /haiku/i.test(m) ? "haiku" : "other") : undefined);
const modelName = (m?: string) => (m ? m.replace(/^claude-/, "").split("-").slice(0, 1).map((x) => x[0].toUpperCase() + x.slice(1)).join("") : "");
const nodeText = (n: GNode) => `${n.label}, ${n.kind === "tool" ? "tool" : n.kind === "you" ? "you" : n.kind}, ${n.calls} call${n.calls === 1 ? "" : "s"}${n.failed ? `, ${n.failed} failed` : ""}${n.state === "waiting" ? ", needs you" : ""}`;
type Fx = { id: number; d: string; dir: "out" | "back"; ok: boolean };
type Ghost = { n: GNode; box: Box; leaving: boolean };

export function AgentGraph({ sid, live, waiting, leadName }: { sid: string; live: boolean; waiting: boolean; leadName: string }) {
  const [g, setG] = useState<Graph | null>(null), [err, setErr] = useState(false), [tries, setTries] = useState(0);
  const [now, setNow] = useState(() => Date.now()), [sel, setSel] = useState<string | null>(null);
  const [ghosts, setGhosts] = useState<Record<string, Ghost>>({}), [fx, setFx] = useState<Fx[]>([]);
  const [pulse, setPulse] = useState<{ r: Record<string, number>; b: Record<string, number>; f: Record<string, number> }>({ r: {}, b: {}, f: {} });
  const [size, setSize] = useState({ w: 986, h: 760 });
  const root = useRef<HTMLDivElement>(null), btns = useRef<Record<string, HTMLButtonElement | null>>({});
  const latest = useRef<{ boxes: Record<string, Box>; g: Graph | null }>({ boxes: {}, g: null }), prev = useRef<Record<string, Ghost>>({}), seq = useRef(0);

  // streaks and ripples for one event, drawn from the boxes of the last render
  const burst = useCallback((e: GEvent, graph: Graph) => {
    const { boxes } = latest.current;
    const call: GCall | undefined = e.k === "call" ? e.call : e.k === "done" ? graph.calls.find((c) => c.id === e.id) : undefined;
    if (!call) return;
    const tool = toolKey(call.tool).key, a = boxes[call.from] ?? boxes.lead, b = boxes[tool];
    if (!a || !b) return;
    const ok = e.k === "done" ? e.ok : true, out = e.k === "call";
    const id = ++seq.current, d = out ? route({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }) : route({ x: b.cx, y: b.cy }, { x: a.cx, y: a.cy });
    setFx((l) => [...l, { id, d, dir: out ? "out" : "back", ok }]);
    setTimeout(() => setFx((l) => l.filter((x) => x.id !== id)), 900);
    const hit = out ? tool : call.from, bump = (m: Record<string, number>, k: string) => ({ ...m, [k]: (m[k] ?? 0) + 1 });
    setPulse((p) => ({ r: bump(p.r, hit), b: out ? bump(p.b, tool) : p.b, f: !out && !ok ? bump(p.f, tool) : p.f }));
  }, []);

  useEffect(() => { // subscribe first, then fetch, then fold what arrived meanwhile
    let dead = false, loaded = false;
    const buf: GEvent[] = [];
    setG(null); setErr(false); setSel(null); setGhosts({}); prev.current = {};
    const h = (ev: Event) => {
      const m = (ev as CustomEvent).detail;
      if (!m || m.id !== sid || !m.e) return;
      if (!loaded) { buf.push(m.e); return; }
      const cur = latest.current.g;
      if (!cur) return;
      const next = applyEvent(cur, m.e);
      if (next === cur) return;
      latest.current.g = next; setG(next); burst(m.e, next);
    };
    window.addEventListener("xenon:graph", h);
    fetch(`/api/sessions/${encodeURIComponent(sid)}/graph`).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const snap: Graph = await r.json();
      if (dead) return;
      const full = buf.reduce((acc, e) => applyEvent(acc, e), snap);
      loaded = true; latest.current.g = full; setG(full); setNow(Date.now());
    }).catch(() => { if (!dead) setErr(true); });
    return () => { dead = true; window.removeEventListener("xenon:graph", h); };
  }, [sid, tries, burst]);

  useEffect(() => { // 1 s ticker drives the idle rules while live
    if (!live) { setNow(Date.now()); return; }
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { const { width, height } = e.contentRect; if (width && height) setSize({ w: Math.round(width), h: Math.round(height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [g?.gone, err]);

  const nodes = useMemo(() => (g && !g.gone ? visible(g, now, live).filter((n) => n.kind !== "you" || waiting) : []), [g, now, live, waiting]);
  const narrow = size.w < 640;
  const { boxes, scale } = useMemo(() => layout(nodes, size.w, size.h, { narrow }), [nodes, size, narrow]);
  latest.current.boxes = boxes;

  useEffect(() => { // nodes that just left shrink out for 420 ms, then are dropped
    const cur: Record<string, Ghost> = {};
    for (const n of nodes) if (boxes[n.id]) cur[n.id] = { n, box: boxes[n.id], leaving: false };
    const gone = Object.entries(prev.current).filter(([id]) => !cur[id]);
    prev.current = cur;
    setGhosts((o) => {
      const next = { ...o };
      for (const id of Object.keys(cur)) delete next[id];
      for (const [id, gh] of gone) next[id] = { ...gh, leaving: true };
      return next;
    });
    if (gone.length) { const t = setTimeout(() => setGhosts((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !v.leaving))), 420); return () => clearTimeout(t); }
  }, [nodes, boxes]);

  const close = () => { const id = sel; setSel(null); if (id) setTimeout(() => btns.current[id]?.focus(), 0); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && sel) { e.stopPropagation(); close(); } };

  if (err) return <div className="ag" data-live={live}><p className="ag-note" role="alert">Couldn't load the graph. <button className="ag-retry" onClick={() => setTries((t) => t + 1)}>Retry</button></p></div>;
  if (!g) return <div className="ag" data-live={live}><p className="ag-note" role="status">Loading graph…</p></div>;
  if (g.gone) return <div className="ag" data-live={live}><p className="ag-note">This session's transcript is gone, so there is no graph.</p></div>;

  const empty = !g.nodes.some((n) => n.kind !== "lead" && n.kind !== "you");
  const failed = g.nodes.reduce((s, n) => s + (n.kind === "tool" ? n.failed : 0), 0);
  const all = [...nodes.map((n) => ({ n, leaving: false })), ...Object.values(ghosts).map((x) => ({ n: x.n, leaving: x.leaving, box: x.box }))];
  const boxOf = (x: { n: GNode; box?: Box }) => x.box ?? boxes[x.n.id];
  const parentOf = (n: GNode) => (n.kind === "agent" ? n.parent : n.kind === "tool" ? n.home ?? n.caller : "lead") ?? "lead";
  const lit = new Set<string>();
  if (sel) { lit.add(sel); const s = g.nodes.find((n) => n.id === sel); if (s) { lit.add(parentOf(s)); for (const n of g.nodes) if (parentOf(n) === sel || n.caller === sel) lit.add(n.id); } }
  const weight = (n: GNode) => {
    const c = g.calls.filter((x) => now - Date.parse(x.at) <= 20_000 && (n.kind === "tool" ? toolKey(x.tool).key === n.id : x.from === n.id)).length;
    return Math.min(4, 1.25 + c * 0.55);
  };
  const card = sel ? g.nodes.find((n) => n.id === sel) : undefined;
  const cardCalls = card ? g.calls.filter((c) => (card.kind === "tool" ? toolKey(c.tool).key === card.id : c.from === card.id)).slice(-4).reverse() : [];
  const leadAgent = (Object.keys(AGENTS) as AgentId[]).find((k) => AGENTS[k].name === leadName) ?? "xe";
  const statusText = (n: GNode) => (n.state === "waiting" ? "Needs you" : n.state === "failed" ? `Failed (${n.failed})` : n.state === "working" ? "Working" : n.state === "done" ? "Done" : "Idle");

  return (
    <div className="ag" ref={root} data-live={live} data-waiting={waiting || undefined} data-narrow={narrow || undefined} data-empty={empty || undefined} onKeyDown={onKey}>
      <div className="ag-bar">
        <b>{leadName}</b>
        {failed > 0 && <span className="ag-chip" data-kind="failed">{failed} failed</span>}
        {waiting && <span className="ag-chip" data-kind="needs">Needs you</span>}
        {!live && <span className="ag-chip" data-kind="ended">Ended</span>}
      </div>
      {empty && <p className="ag-note" role="status">No calls yet</p>}
      <div className="ag-stage" style={{ width: size.w, height: size.h, "--ag-scale": scale } as CSSProperties}>
        <svg className="ag-links" width={size.w} height={size.h} aria-hidden="true">
          {all.filter(({ n }) => n.kind !== "lead").map((x) => {
            const b = boxOf(x), a = boxes[parentOf(x.n)] ?? boxes.lead;
            if (!b || !a) return null;
            return <path key={x.n.id} className="ag-link" pathLength={1} d={route({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy })}
              data-kind={x.n.kind} data-state={x.n.state} data-dim={sel && !(lit.has(x.n.id) && lit.has(parentOf(x.n))) ? "" : undefined}
              data-leaving={x.leaving || undefined} data-flash={(pulse.f[x.n.id] ?? 0) % 2 || undefined} data-flashed={pulse.f[x.n.id] ? "" : undefined}
              style={{ "--w": weight(x.n) } as CSSProperties} />;
          })}
        </svg>
        <div className="ag-nodes">
          {fx.map((s) => <span key={s.id} className="ag-streak" data-dir={s.dir} data-ok={s.ok} style={{ offsetPath: `path("${s.d}")` }} aria-hidden="true" />)}
          {all.map((x) => {
            const n = x.n, b = boxOf(x);
            if (!b) return null;
            const m = modelOf(n.model);
            return (
              <button key={n.id} ref={(el) => { btns.current[n.id] = el; }} className="ag-node" type="button" aria-label={nodeText(n)} aria-pressed={sel === n.id}
                data-kind={n.kind} data-state={n.state} data-model={m} data-sel={sel === n.id || undefined} data-dim={sel && !lit.has(n.id) ? "" : undefined}
                data-leaving={x.leaving || undefined} data-ripple={(pulse.r[n.id] ?? 0) % 2} data-bump={(pulse.b[n.id] ?? 0) % 2}
                style={{ left: b.x, top: b.y, width: b.w, height: b.h }} onClick={() => setSel(sel === n.id ? null : n.id)} disabled={x.leaving}>
                <span className="ag-ring">{n.kind === "lead" && <Avatar agent={leadAgent} status={waiting ? "waiting" : live && n.state === "working" ? "working" : "idle"} size={48} />}</span>
                <span className="ag-name">{n.kind === "lead" ? leadName : n.kind === "you" ? "You" : n.label}</span>
                {n.kind === "agent" && <span className="ag-sub">{[modelName(n.model), n.skill].filter(Boolean).join(" · ")}{n.nested ? ` · ${n.nested} steps · ${n.nestedCalls} calls` : ""}</span>}
                {n.kind === "tool" && <span className="ag-badge">{n.calls}</span>}
                {n.kind === "tool" && n.failed > 0 && <span className="ag-fail">{n.failed} failed</span>}
                {(n.kind === "you" || (n.kind === "lead" && waiting)) && <span className="ag-sub">Needs you</span>}
              </button>
            );
          })}
        </div>
      </div>
      {card && (
        <aside className="ag-card" data-dock={narrow ? "bottom" : "top"} aria-label={`${card.label} details`}>
          <button className="ag-x" type="button" aria-label="Close" onClick={close}>×</button>
          <b>{card.kind === "lead" ? leadName : card.label}</b>
          <p>{statusText(card)} · {card.calls} call{card.calls === 1 ? "" : "s"}{card.failed ? ` · ${card.failed} failed` : ""}</p>
          {card.kind === "agent" && <p>Asked to: {card.label}{card.skill ? ` (${card.skill})` : ""}</p>}
          <ul className="ag-calls">{cardCalls.map((c) => <li key={c.id} data-ok={c.ok}><span>{c.label}</span> <time>{hms(c.at)}</time> <i>{ago(c.at, now)}</i>{c.ok === false && " (failed)"}</li>)}</ul>
          {!cardCalls.length && <p>No calls yet.</p>}
        </aside>
      )}
      <ul className="ag-vh" aria-label="Agents and tools">{g.nodes.filter((n) => n.kind !== "you" || waiting).map((n) => <li key={n.id}>{nodeText(n)}</li>)}</ul>
    </div>
  );
}
