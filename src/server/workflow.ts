import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { DB } from "./db.ts";
import { maskSecrets } from "./ask.ts";
import type { Lane, WHandoff, WStatus, WStep, Workflow } from "../lib/workflow-layout.ts";

export const LIVE = ["working", "waiting_on_you", "idle"];
const GATES: Record<string, string> = { "approve-plan": "Approve plan" };
const clip = (s: unknown) => maskSecrets(String(s ?? "").replace(/\s+/g, " ").trim()).slice(0, 200);
const tm = (t?: string) => (t ? Date.parse(t) : NaN);

interface Call { desc: string; model?: string; prompt: string; owner: string }
interface Ev { k: "slash" | "prompt" | "skill" | "ask" | "agent"; ts?: string; text?: string; args?: string; n?: number; id?: string }
interface Ag {
  id: string; meta: any; skills: string[]; final: string; first?: string; last?: string; call?: Call;
  parent: string; depth: number; nested: number; label: string; model?: string;
}

export const parse = (p: string): any[] => {
  let raw = "";
  try { raw = readFileSync(p, "utf8"); } catch { return []; }
  return raw.split("\n").flatMap((l) => { try { const o = JSON.parse(l); return o && typeof o === "object" ? [o] : []; } catch { return []; } });
};
export const blocks = (o: any): any[] => {
  const c = o?.message?.content;
  return (typeof c === "string" ? [{ type: "text", text: c }] : Array.isArray(c) ? c : []).filter((b) => b && typeof b === "object");
};
const text = (o: any) => blocks(o).filter((b) => b.type === "text").map((b) => String(b.text)).join(" ");
export const stamp = (o: any): string | undefined => (typeof o.timestamp === "string" && !isNaN(Date.parse(o.timestamp)) ? o.timestamp : undefined);

/** Real Claude transcripts hold many other line types; only user and assistant lines count (api-request-blob repeats tool calls). */
function scan(lines: any[], owner: string, calls: Map<string, Call>) {
  const evs: Ev[] = [], skills: string[] = [], answered = new Set<string>();
  let final = "";
  for (const o of lines) {
    const ts = stamp(o);
    if (o.type === "user") {
      const res = blocks(o).filter((b) => b.type === "tool_result");
      res.forEach((b) => answered.add(b.tool_use_id));
      if (o.isMeta || res.length) continue;
      const t = text(o), slash = t.match(/<command-name>\/(\S+)<\/command-name>/);
      if (slash) evs.push({ k: "slash", ts, text: slash[1], args: t.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? "" });
      else if (t.trim() && !t.startsWith("<") && !/<(agent-message|task-notification|system-reminder)/.test(t)) evs.push({ k: "prompt", ts, text: t });
    } else if (o.type === "assistant") {
      for (const b of blocks(o)) {
        const i = b.input && typeof b.input === "object" ? b.input : {};
        if (b.type === "text" && b.text) final = String(b.text);
        else if (b.type !== "tool_use") continue;
        else if (b.name === "Skill") { skills.push(String(i.skill)); evs.push({ k: "skill", ts, text: String(i.skill) }); }
        else if (b.name === "AskUserQuestion") {
          const q = Array.isArray(i.questions) ? i.questions : [];
          evs.push({ k: "ask", ts, n: q.length, text: q.map((x: any) => x?.question).join(" / "), id: b.id });
        } else if (b.name === "Agent") {
          calls.set(b.id, { desc: String(i.description ?? ""), model: typeof i.model === "string" ? i.model : undefined, prompt: String(i.prompt ?? ""), owner });
          evs.push({ k: "agent", ts, id: b.id });
        }
      }
    }
  }
  return { evs, skills, final, answered };
}

/** The projects subdirectory holding this session's transcript, or undefined when it is gone. */
export function findTranscriptDir(projectsDir: string, sid: string): string | undefined {
  let dirs: string[] = [];
  try { dirs = readdirSync(projectsDir); } catch { /* missing projects dir reads as gone */ }
  return dirs.map((d) => join(projectsDir, d)).find((d) => existsSync(join(d, `${sid}.jsonl`)));
}

/** Parsed subagent transcripts; `id` keeps the `agent-` prefix. */
export function loadSubagents(dir: string, sid: string): { id: string; lines: any[]; meta: any }[] {
  const sub = join(dir, sid, "subagents");
  let files: string[] = [];
  try { files = readdirSync(sub).filter((f) => /^agent-.+\.jsonl$/.test(f)); } catch { /* no subagents */ }
  return files.map((f) => {
    const id = f.slice(0, -".jsonl".length), lines = parse(join(sub, f));
    let meta: any = {};
    try { meta = JSON.parse(readFileSync(join(sub, `${id}.meta.json`), "utf8")) ?? {}; } catch { /* meta may not exist while a helper runs */ }
    return { id, lines, meta };
  });
}

export function readWorkflow(
  db: DB, sid: string, { projectsDir = join(homedir(), ".claude/projects"), now = Date.now() }: { projectsDir?: string; now?: number } = {},
): Workflow | null {
  const s = db.prepare("SELECT id, status, worktree, started_at FROM sessions WHERE id = ?").get(sid) as any;
  if (!s || !/^[0-9a-f-]{36}$/i.test(sid)) return null;
  const live = LIVE.includes(s.status);
  const dir = findTranscriptDir(projectsDir, sid);
  if (!dir) return { gone: true, live, steps: [], handoffs: [] };

  // shortcut: re-parses every transcript on each 5 s poll; cache by path+mtime if a session grows past ~50 MB (real 90 MB+ files cost 0.4-0.6 s).
  const calls = new Map<string, Call>();
  const main = scan(parse(join(dir, `${sid}.jsonl`)), "main", calls);
  const loaded = loadSubagents(dir, sid).map((a) => ({ ...a, ...scan(a.lines, a.id, calls) }));

  const ags = new Map<string, Ag>(), byCall = new Map<string, Ag>();
  for (const l of loaded) {
    const ts = l.lines.map(stamp).filter(Boolean) as string[];
    const p = text(l.lines.find((o) => o.type === "user") ?? {});
    const tuid = l.meta.toolUseId ?? (p ? [...calls].find(([, c]) => c.prompt === p)?.[0] : undefined);
    const call = calls.get(tuid);
    const a: Ag = {
      id: l.id, meta: l.meta, skills: l.skills, final: l.final, first: ts[0], last: ts.at(-1), call, parent: call?.owner ?? "main",
      depth: 1, nested: 0, label: String(l.meta.description ?? call?.desc ?? "Helper"),
      model: clip([l.meta.pickedEffortModel, call?.model].find((x) => typeof x === "string")) || undefined,
    };
    ags.set(a.id, a);
    if (call) byCall.set(tuid, a);
  }
  for (const a of ags.values()) { let p = a.parent; while (p !== "main" && a.depth < 10) { a.depth++; p = ags.get(p)?.parent ?? "main"; } }
  const isRunner = (a?: Ag) => !!a && a.depth === 1 && a.skills.includes("ship-plan");
  const lvl = (a: Ag) => a.depth === 1 || (a.depth === 2 && isRunner(ags.get(a.parent)));
  // anything deeper than a step folds into the nearest step above it
  for (const a of ags.values()) {
    let h: Ag | undefined = a;
    for (let n = 0; h && !lvl(h) && n < 10; n++) h = ags.get(h.parent);
    if (h && h !== a && lvl(h)) h.nested++;
  }
  const fin = (a: Ag) => a.meta.finished === true || !live || !(now - tm(a.last) < 60_000);

  const steps: WStep[] = [], handoffs: WHandoff[] = [];
  const add = (st: Omit<WStep, "id">, h?: Partial<WHandoff>) => {
    const id = `s${steps.length}`;
    steps.push({ id, ...st });
    if (h) handoffs.push({ step: id, from: "you", to: st.lane, toName: st.label, what: "", state: "handed", at: st.at, ...h });
  };
  const helper = (a: Ag, from: Lane, o: { label?: string; status?: WStatus; output?: string } = {}) => {
    const status = o.status ?? (fin(a) ? "done" : "active"), dur = tm(a.last) - tm(a.first), prompt = clip(a.call?.prompt);
    add(
      { lane: "helpers", kind: "task", label: o.label ?? a.label, status, model: a.model, at: a.first, durMs: dur >= 0 ? dur : undefined,
        output: o.output ?? clip(a.final.split("\n")[0]), nested: a.nested || undefined },
      { from, what: prompt, gave: prompt, took: clip(a.final), state: status === "failed" ? "failed" : status === "active" ? "active" : "handed" },
    );
  };

  function planDir(a: Ag): string | undefined {
    const wt = s.worktree && resolve(s.worktree);
    if (!wt) return;
    const m = a.call?.prompt.match(/\.plans\/([^\s`'"/]+)/);
    const d = m && resolve(wt, ".plans", m[1]);
    if (d && d.startsWith(wt + sep) && existsSync(d)) return d;
    try {
      const mt = (x: string) => statSync(join(x, "tier.md")).mtimeMs, plans = join(wt, ".plans");
      return readdirSync(plans).map((n) => join(plans, n)).filter((x) => existsSync(join(x, "tier.md")) && mt(x) >= (Date.parse(s.started_at) || 0)).sort((x, y) => mt(y) - mt(x))[0];
    } catch { return; }
  }

  let tier: Workflow["tier"], loop: string | undefined, planned: number | undefined, finished: number | undefined, pending = 0, hasRunner = false;
  function runner(a: Ag) {
    hasRunner = true;
    const d = planDir(a), rd = (f: string) => { try { return readFileSync(join(d!, f), "utf8"); } catch { return ""; } };
    const t = d ? rd("tier.md") : "", rs = d ? rd("run-state.md") : "";
    tier = t.match(/^TIER:\s*([SML])/m)?.[1] as Workflow["tier"]; loop = clip(t.match(/^LOOP:\s*(\S+)/m)?.[1]) || undefined;
    const plan = (t.split(/^## Steps\s*$/m)[1]?.split(/^## /m)[0] ?? "").split("\n")
      .map((l) => l.match(/^\d+\.\s+(.*?)(?:\s+—\s+\S+)?\s*$/)?.[1]).filter(Boolean) as string[];
    const entries = rs.split(/^## /m).slice(1)
      .map((c) => ({ name: c.split("\n")[0].trim(), st: c.match(/^status:\s*(\w+)/m)?.[1], out: c.match(/^outcome:\s*(.*)/m)?.[1] ?? "" }))
      .filter((e) => e.name !== "Report back" && ["done", "failed", "skipped"].includes(e.st!));
    planned = t ? plan.length : undefined; finished = entries.length;

    const dur = tm(a.last) - tm(a.first);
    add({ lane: "runner", kind: "task", label: "Run ship-plan", status: "done", model: a.model, at: a.first, durMs: dur >= 0 ? dur : undefined, output: clip(a.final) },
      { from: "session", what: clip(d ? d.slice(resolve(s.worktree).length + 1) : a.call?.prompt) });
    const r = steps.at(-1)!, rh = handoffs.at(-1)!;
    const hs = [...ags.values()].filter((h) => h.parent === a.id && lvl(h)).sort((x, y) => tm(x.first) - tm(y.first));
    let i = 0, active = 0;
    for (const e of entries) {
      if (e.st === "skipped") { add({ lane: "helpers", kind: "task", label: e.name, status: "skipped", output: clip(e.out) }); continue; }
      const h = hs[i++], o = { label: e.name, status: e.st as WStatus, output: clip(e.out) };
      if (h) helper(h, "runner", o); else add({ lane: "helpers", kind: "task", ...o });
    }
    for (const h of hs.slice(i)) { helper(h, "runner"); if (steps.at(-1)!.status === "active") active++; }
    // queue by position: names differ between tier.md and run-state.md
    const queued = plan.slice(entries.length + active);
    for (const q of queued) add({ lane: "helpers", kind: "task", label: q, status: "queued" });
    pending += queued.length;
    if (live && (active || queued.length)) { r.status = "active"; rh.state = "active"; }
  }

  add({ lane: "you", kind: "start", label: "Start", status: "done", at: s.started_at });
  main.evs.forEach((e, i) => {
    const dur = tm(main.evs[i + 1]?.ts) - tm(e.ts), durMs = dur >= 0 ? dur : undefined;
    if (e.k === "slash") {
      if (GATES[e.text!]) add({ lane: "you", kind: "gate", label: GATES[e.text!], status: "done", at: e.ts }, { to: "session", toName: `/${e.text}`, what: GATES[e.text!], state: "approved" });
      add({ lane: "session", kind: "task", label: `/${e.text}`, status: "done", at: e.ts, durMs, output: clip(e.args) }, { what: clip(e.args) });
    } else if (e.k === "skill") {
      const p = main.evs[i - 1];
      if (!(p?.k === "slash" && p.text === e.text)) add({ lane: "session", kind: "task", label: e.text!, status: "done", at: e.ts, durMs });
    } else if (e.k === "prompt") {
      add({ lane: "you", kind: "gate", label: "Your reply", status: "done", at: e.ts, output: clip(e.text) }, { to: "session", toName: "Session", what: clip(e.text) });
    } else if (e.k === "ask") {
      const waiting = i === main.evs.length - 1 && s.status === "waiting_on_you" && !main.answered.has(e.id!);
      add({ lane: "you", kind: "gate", label: `Answer ${e.n} question${e.n === 1 ? "" : "s"}`, status: waiting ? "waiting" : "done", at: e.ts, output: clip(e.text) },
        { from: "session", toName: "You", what: clip(e.text), state: waiting ? "active" : "answered" });
    } else {
      const a = byCall.get(e.id!);
      if (!a) return;
      if (isRunner(a)) runner(a); else helper(a, "session");
    }
  });
  if (s.status === "working" && !hasRunner) {
    const last = steps.findLast((x) => x.lane === "session");
    if (last) last.status = "active";
  }
  add({ lane: "you", kind: "end", label: "End", status: !live && !pending ? "done" : "queued" });
  steps.forEach((x) => (x.label = clip(x.label)));
  handoffs.forEach((h) => (h.toName = clip(h.toName)));
  return { live, tier, loop, planned, finished, steps, handoffs };
}
