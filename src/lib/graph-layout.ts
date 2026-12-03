export type GKind = "lead" | "agent" | "tool" | "you";
export type GState = "working" | "done" | "failed" | "waiting" | "idle";
export interface GNode {
  id: string;            // "lead", "you", bare agent hex, or tool key ("Bash", "mcp__plane")
  kind: GKind; label: string; parent?: string;   // agents: parent agent id ("lead" for top level)
  agentType?: string; model?: string; skill?: string;  // agents
  caller?: string;       // tools: latest caller id
  state: GState; calls: number; failed: number;
  first?: string; last?: string; stoppedAt?: string; // ISO times
  home?: string;         // client only: the agent a tool is drawn beside
  nested?: number; nestedCalls?: number; // client only: ended view folding
}
export interface GCall { id: string; from: string; tool: string; label: string; at: string; endAt?: string; ok?: boolean }
export interface Graph { gone?: boolean; live: boolean; nodes: GNode[]; calls: GCall[] } // calls: newest 200, oldest first
export type GEvent =
  | { k: "call"; call: GCall }
  | { k: "done"; id: string; ok: boolean; at: string }
  | { k: "spawn"; node: GNode; at: string }
  | { k: "stop"; id: string; at: string }
  | { k: "parent"; id: string; parent: string };

/** The node a link is drawn to: an agent's parent, a tool's home or caller, otherwise the lead. */
export const parentOf = (n: GNode): string => (n.kind === "agent" ? n.parent : n.kind === "tool" ? n.home ?? n.caller : "lead") ?? "lead";

/** The tool node a call belongs to: `mcp__<server>__<tool>` groups per server, anything else is its own node. */
export function toolKey(name: string): { key: string; label: string } {
  const m = name.match(/^mcp__(.+?)__/);
  return m ? { key: `mcp__${m[1]}`, label: m[1] } : { key: name, label: name };
}

const clone = (g: Graph): Graph => ({ ...g, nodes: g.nodes.map((n) => ({ ...n })), calls: [...g.calls] });

/** Folds one live event into a graph and returns a new graph. Events already in the snapshot change nothing. */
export function applyEvent(g: Graph, e: GEvent): Graph {
  if (e.k === "call" && g.calls.some((c) => c.id === e.call.id)) return g;
  if (e.k === "spawn" && g.nodes.some((n) => n.id === e.node.id)) return g;
  if (e.k === "done" && g.calls.find((c) => c.id === e.id)?.endAt) return g;
  const r = clone(g), find = (id: string) => r.nodes.find((n) => n.id === id);
  if (e.k === "call") {
    const { key, label } = toolKey(e.call.tool);
    r.calls = [...r.calls, e.call].slice(-200);
    const t = find(key);
    if (t) Object.assign(t, { calls: t.calls + 1, caller: e.call.from, last: e.call.at, state: "working" });
    else r.nodes.push({ id: key, kind: "tool", label, caller: e.call.from, state: "working", calls: 1, failed: 0, first: e.call.at, last: e.call.at });
    const a = find(e.call.from);
    if (a) Object.assign(a, { calls: a.calls + 1, state: "working" });
  } else if (e.k === "done") {
    const c = r.calls.find((x) => x.id === e.id);
    if (!c) return g;
    r.calls = r.calls.map((x) => (x === c ? { ...c, endAt: e.at, ok: e.ok } : x));
    const t = find(toolKey(c.tool).key);
    if (t) { if (!e.ok) { t.failed++; t.state = "failed"; } else if (t.state === "working") t.state = "idle"; }
  } else if (e.k === "spawn") r.nodes.push({ ...e.node });
  else if (e.k === "stop") { const n = find(e.id); if (n) Object.assign(n, { state: "done", stoppedAt: e.at }); }
  else { const n = find(e.id); if (n) n.parent = e.parent; }
  return r;
}

const TOOL_IDLE = 60_000, DONE_LINGER = 30_000, REHOME = 3_000;
const ms = (s?: string) => (s ? Date.parse(s) : NaN);

/**
 * The nodes to draw. Live: idle tools, finished subagents and tools whose last caller left are dropped.
 * Each tool gets `home`, the agent it sits beside, and each agent gets `parent` re-pointed at its nearest drawn ancestor.
 * Ended (live false): the lead, its direct subagents and every tool, deeper agents folded into their direct subagent.
 */
export function visible(g: Graph, now: number, live: boolean): GNode[] {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const up = (n: GNode) => byId.get(n.parent ?? "lead");
  const agents = g.nodes.filter((n) => n.kind === "agent");
  let drawn: Set<string>;
  const fold = new Map<string, GNode>(); // ended: agent id -> its direct subagent
  if (live) {
    const out = (n: GNode) => n.state === "done" && now - ms(n.stoppedAt) > DONE_LINGER;
    drawn = new Set(["lead", "you", ...agents.filter((a) => !out(a)).map((a) => a.id)]);
    for (const t of g.nodes) if (t.kind === "tool" && !(now - ms(t.last) > TOOL_IDLE)) drawn.add(t.id);
    for (const t of g.nodes) {
      const c = t.kind === "tool" && t.caller ? byId.get(t.caller) : undefined;
      if (c?.kind === "agent" && !drawn.has(c.id)) drawn.delete(t.id);
    }
  } else {
    drawn = new Set(g.nodes.filter((n) => n.kind !== "agent" || (n.parent ?? "lead") === "lead").map((n) => n.id));
    for (const a of agents) {
      let top = a, guard = 0;
      while (top.parent && top.parent !== "lead" && byId.has(top.parent) && guard++ < 50) top = byId.get(top.parent)!;
      if (top !== a) fold.set(a.id, top);
    }
  }
  const nearest = (id: string | undefined): string => { // nearest drawn agent at or above id
    for (let n = id ? byId.get(id) : undefined, i = 0; n && i < 50; n = up(n), i++) if (drawn.has(n.id)) return n.id;
    return "lead";
  };
  const calls = new Map<string, GCall[]>();
  for (const c of g.calls) { const k = toolKey(c.tool).key; calls.set(k, [...(calls.get(k) ?? []), c]); }
  const nested = new Map<string, { n: number; calls: number }>();
  for (const [id, top] of fold) { const s = nested.get(top.id) ?? { n: 0, calls: 0 }; s.n++; s.calls += byId.get(id)!.calls; nested.set(top.id, s); }
  return g.nodes.filter((n) => drawn.has(n.id)).map((n) => {
    const o = { ...n };
    if (n.kind === "agent") o.parent = nearest(n.parent);
    if (n.kind === "tool") {
      // stays with the agent that used it first inside the last 3 s, so a new caller takes over only once the old one is quiet
      const win = (calls.get(n.id) ?? []).filter((c) => now - ms(c.at) <= REHOME);
      const home = live && win.length ? win[0].from : n.caller;
      o.home = live ? nearest(home) : fold.get(home ?? "")?.id ?? nearest(home);
    }
    const s = nested.get(n.id);
    if (s) { o.nested = s.n; o.nestedCalls = s.calls + n.calls; }
    return o;
  });
}

export interface Box { x: number; y: number; w: number; h: number; cx: number; cy: number } // top-left, size, and the anchor links meet
export interface Pt { x: number; y: number }

/** Lead in the middle, children fanned out facing away from their parent, overlaps pushed apart, fitted to the pane. */
export function layout(nodes: GNode[], W: number, H: number, opt: { narrow?: boolean } = {}): { boxes: Record<string, Box>; scale: number } {
  const k = opt.narrow ? 0.75 : 1, RAD = { agent: 190 * k, tool: 130 * k, you: 140 * k, lead: 0 };
  const rank = { agent: 0, tool: 1, you: 2, lead: 3 };
  const kids: Record<string, GNode[]> = {}, ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (n.kind === "lead") continue;
    let p = parentOf(n);
    if (p === n.id || !ids.has(p)) p = "lead";
    (kids[p] ??= []).push(n);
  }
  const size = (n: GNode): [number, number, number] =>
    n.kind === "lead" ? [100, 60, 22] : n.kind === "agent" ? [80, 48, 20] : n.kind === "tool" ? [(44 + n.label.length * 7.4 + 26) / 2 + 8, 24, 0] : [74, 24, 0];
  type P = { x: number; y: number; tx: number; ty: number; hw: number; hh: number; oy: number; root: boolean };
  const pos: Record<string, P> = {}, seen = new Set<string>();
  const place = (n: GNode, x: number, y: number, dir: number | null) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    const [hw, hh, oy] = size(n);
    pos[n.id] = { x, y, tx: x, ty: y, hw: hw * k, hh: hh * k, oy: oy * k, root: n.kind === "lead" };
    const ks = (kids[n.id] ?? []).slice().sort((a, b) => rank[a.kind] - rank[b.kind] || (a.first ?? "").localeCompare(b.first ?? "") || a.id.localeCompare(b.id));
    ks.forEach((c, i) => {
      const m = ks.length, width = Math.min(170, 46 * (m - 1));
      const a = dir === null ? -90 + ((i + 0.5) * 360) / m : dir + (m > 1 ? -width / 2 + (i * width) / (m - 1) : 0);
      const r = RAD[c.kind] + (dir === null ? 0 : Math.max(0, m - 4) * 12), t = (a * Math.PI) / 180;
      place(c, x + r * Math.cos(t), y + r * Math.sin(t), a);
    });
  };
  const lead = nodes.find((n) => n.kind === "lead");
  if (lead) place(lead, 0, 0, null);
  const all = Object.keys(pos), list = all.map((id) => pos[id]);
  // shortcut: pairwise O(n^2) push, fine for the few dozen nodes a pane can show
  const push = () => {
    let hit = false;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      const dx = B.x - A.x, dy = B.y + B.oy - (A.y + A.oy), ox = A.hw + B.hw - Math.abs(dx), oy = A.hh + B.hh - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      hit = true;
      const mx = ox < oy ? (dx >= 0 ? ox : -ox) : 0, my = ox < oy ? 0 : dy >= 0 ? oy : -oy;
      if (A.root) { B.x += mx; B.y += my; } else if (B.root) { A.x -= mx; A.y -= my; } else { A.x -= mx / 2; A.y -= my / 2; B.x += mx / 2; B.y += my / 2; }
    }
    return hit;
  };
  for (let it = 0; it < 80; it++) {
    push();
    for (const P of list) if (!P.root) { P.x += (P.tx - P.x) * 0.04; P.y += (P.ty - P.y) * 0.04; }
  }
  for (let it = 0; it < 400 && push(); it++); // the pull can re-create overlaps: finish without it
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const P of list) { x0 = Math.min(x0, P.x - P.hw); x1 = Math.max(x1, P.x + P.hw); y0 = Math.min(y0, P.y + P.oy - P.hh); y1 = Math.max(y1, P.y + P.oy + P.hh); }
  if (!list.length) x0 = y0 = -1, x1 = y1 = 1;
  const scale = Math.max(0.6, Math.min(1, (W - 40) / (x1 - x0), (H - 30) / (y1 - y0)));
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, boxes: Record<string, Box> = {};
  for (const id of all) {
    const P = pos[id], cx = W / 2 + (P.x - mx) * scale, cy = H / 2 + (P.y - my) * scale;
    boxes[id] = { x: cx - P.hw * scale, y: cy + P.oy * scale - P.hh * scale, w: 2 * P.hw * scale, h: 2 * P.hh * scale, cx, cy };
  }
  return { boxes, scale };
}

/** Right-angle route with one rounded bend (up to 8 px). Always `M L Q L` so a CSS `d` transition can morph it. */
export function route(a: Pt, b: Pt): string {
  const f = (v: number) => v.toFixed(1), dx = b.x - a.x, dy = b.y - a.y, ax = Math.abs(dx), ay = Math.abs(dy);
  const R = Math.min(8, ax / 2, ay / 2), sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  if (ax < 2 || ay < 2 || R < 1) { const hx = (a.x + b.x) / 2, hy = (a.y + b.y) / 2; return `M ${f(a.x)} ${f(a.y)} L ${f(hx)} ${f(hy)} Q ${f(hx)} ${f(hy)} ${f(hx)} ${f(hy)} L ${f(b.x)} ${f(b.y)}`; }
  if (ay >= ax) return `M ${f(a.x)} ${f(a.y)} L ${f(a.x)} ${f(b.y - sy * R)} Q ${f(a.x)} ${f(b.y)} ${f(a.x + sx * R)} ${f(b.y)} L ${f(b.x)} ${f(b.y)}`;
  return `M ${f(a.x)} ${f(a.y)} L ${f(b.x - sx * R)} ${f(a.y)} Q ${f(b.x)} ${f(a.y)} ${f(b.x)} ${f(a.y + sy * R)} L ${f(b.x)} ${f(b.y)}`;
}
