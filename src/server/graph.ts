import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { maskSecrets } from "./ask.ts";
import { toolLabel } from "./hooks.ts";
import { blocks, findTranscriptDir, loadSubagents, parse, stamp } from "./workflow.ts";
import { toolKey } from "../lib/graph-layout.ts";
import type { GCall, GEvent, GNode, Graph } from "../lib/graph-layout.ts";

const LIVE = ["working", "waiting_on_you", "idle"];

export const shortModel = (m: unknown): string | undefined => String(m ?? "").match(/opus|sonnet|haiku/i)?.[0].replace(/^./, (c) => c.toUpperCase());

export function readGraph(
  db: DB, sid: string, { projectsDir = join(homedir(), ".claude/projects"), now = Date.now() }: { projectsDir?: string; now?: number } = {},
): Graph | null {
  const s = db.prepare("SELECT id, status FROM sessions WHERE id = ?").get(sid) as any;
  if (!s || !/^[0-9a-f-]{36}$/i.test(sid)) return null;
  const live = LIVE.includes(s.status);
  const dir = findTranscriptDir(projectsDir, sid);
  if (!dir) return { gone: true, live, nodes: [], calls: [] };

  const mk = (n: Partial<GNode> & Pick<GNode, "id" | "kind" | "label">): GNode => ({ state: "idle", calls: 0, failed: 0, ...n });
  const lead = mk({ id: "lead", kind: "lead", label: "lead", state: s.status === "waiting_on_you" ? "waiting" : live ? "working" : "done" });
  const tools = new Map<string, GNode>(), calls = new Map<string, GCall>(), agentCalls = new Map<string, { owner: string; desc?: string; model?: string }>();
  const made = new Map<string, number>(), skills = new Map<string, string>();

  const scan = (lines: any[], owner: string) => {
    for (const o of lines) {
      const at = stamp(o);
      if (o.type === "assistant") {
        for (const b of blocks(o)) {
          if (b.type !== "tool_use" || typeof b.name !== "string" || typeof b.id !== "string") continue;
          const input = b.input && typeof b.input === "object" ? b.input : {};
          if (b.name === "Agent" || b.name === "Task") { agentCalls.set(b.id, { owner, desc: input.description, model: input.model }); continue; }
          if (b.name === "SubagentHandback" || calls.has(b.id) || !at) continue;
          const { key, label } = toolKey(b.name);
          calls.set(b.id, { id: b.id, from: owner, tool: key, label: maskSecrets(toolLabel({ tool_name: b.name, tool_input: input }) ?? b.name), at });
          const t = tools.get(key) ?? tools.set(key, mk({ id: key, kind: "tool", label })).get(key)!;
          t.calls++;
          made.set(owner, (made.get(owner) ?? 0) + 1);
          if (b.name === "Skill" && input.skill) skills.set(owner, String(input.skill));
        }
      } else if (o.type === "user") {
        for (const b of blocks(o)) {
          const c = b.type === "tool_result" ? calls.get(b.tool_use_id) : undefined;
          if (!c) continue;
          c.endAt = at; c.ok = b.is_error !== true;
          if (!c.ok) tools.get(c.tool)!.failed++;
        }
      }
    }
  };

  scan(parse(join(dir, `${sid}.jsonl`)), "lead");
  const subs = loadSubagents(dir, sid).map((a) => ({ ...a, hex: a.id.replace(/^agent-/, "") }));
  for (const a of subs) scan(a.lines, a.hex);

  const agents = subs.map((a) => {
    const call = agentCalls.get(a.meta.toolUseId), ts = a.lines.map(stamp).filter(Boolean) as string[], last = ts.at(-1);
    const done = a.meta.finished === true || !live || !last || now - Date.parse(last) >= 60_000;
    return mk({
      id: a.hex, kind: "agent", parent: call?.owner ?? "lead", label: maskSecrets(String(a.meta.description ?? call?.desc ?? "Helper")).slice(0, 60),
      agentType: a.meta.agentType, model: shortModel(a.meta.pickedEffortModel ?? call?.model), skill: skills.get(a.hex),
      first: ts[0], last, state: done ? "done" : "working", stoppedAt: done ? last : undefined, calls: made.get(a.hex) ?? 0,
    });
  });
  lead.calls = made.get("lead") ?? 0; lead.skill = skills.get("lead");
  const sorted = [...calls.values()].sort((x, y) => x.at.localeCompare(y.at));
  for (const t of tools.values()) {
    const c = sorted.findLast((c) => c.tool === t.id)!; // every tool node was made with a call
    t.state = c.ok === false ? "failed" : "idle"; t.last = c.at; t.caller = c.from;
  }
  return { live, nodes: [lead, mk({ id: "you", kind: "you", label: "you" }), ...agents, ...tools.values()], calls: sorted.slice(-200) };
}

interface Pending { toolUseId: string; owner: string; desc?: string; type?: string; model?: string }
interface SidState { pending: Pending[]; owners: Map<string, string>; agents: Map<string, { parent: string; confirmed: boolean; tries: number }>; dir?: string | null }

/** Turns hook payloads into `session.graph` bus events. State is in memory only. */
export class LiveGraph {
  private sids = new Map<string, SidState>();
  private projectsDir: string;
  constructor(private bus: EventBus, opts: { projectsDir?: string } = {}) { this.projectsDir = opts.projectsDir ?? join(homedir(), ".claude/projects"); }

  hook(sid: string, p: any): void {
    const ev = String(p?.hook_event_name ?? "");
    if (ev === "SessionEnd") { this.sids.delete(sid); return; }
    const st = this.sids.get(sid) ?? this.sids.set(sid, { pending: [], owners: new Map(), agents: new Map() }).get(sid)!;
    const emit = (e: GEvent) => this.bus.emit({ type: "session.graph", id: sid, e });
    const at = new Date().toISOString(), name = p.tool_name, from = typeof p.agent_id === "string" ? p.agent_id : "lead";
    const agentTool = name === "Agent" || name === "Task", skip = agentTool || name === "SubagentHandback";
    const id = typeof p.tool_use_id === "string" ? p.tool_use_id : undefined;
    if (ev === "PreToolUse") {
      if (agentTool && id) {
        const i = p.tool_input ?? {};
        st.pending.push({ toolUseId: id, owner: from, desc: i.description, type: i.subagent_type, model: i.model });
        st.owners.set(id, from);
        if (st.owners.size > 500) st.owners.delete(st.owners.keys().next().value!);
      } else if (!skip && name) {
        emit({ k: "call", call: { id: id ?? `${at}-${name}`, from, tool: toolKey(name).key, label: toolLabel(p) ?? name, at } });
      }
    } else if ((ev === "PostToolUse" || ev === "PostToolUseFailure") && id && !skip) {
      emit({ k: "done", id, ok: ev === "PostToolUse", at });
    } else if (ev === "SubagentStart" && typeof p.agent_id === "string") {
      const i = st.pending.findIndex((x) => x.type === p.agent_type), e = st.pending.splice(i < 0 ? 0 : i, 1)[0];
      const parent = e?.owner ?? "lead";
      st.agents.set(p.agent_id, { parent, confirmed: false, tries: 0 });
      emit({ k: "spawn", at, node: { id: p.agent_id, kind: "agent", parent, label: maskSecrets(String(e?.desc || p.agent_type || "Helper")).slice(0, 60), agentType: p.agent_type, model: shortModel(e?.model), state: "working", calls: 0, failed: 0, first: at } });
    } else if (ev === "SubagentStop" && typeof p.agent_id === "string") {
      emit({ k: "stop", id: p.agent_id, at });
    }
    if (typeof p.agent_id === "string") this.confirm(sid, st, p.agent_id, emit);
  }

  /** Reads the subagent's meta file (never a payload path) and corrects a wrong guessed parent once. */
  private confirm(sid: string, st: SidState, hex: string, emit: (e: GEvent) => void) {
    const a = st.agents.get(hex);
    if (!a || a.confirmed || a.tries >= 5 || !/^[a-z0-9]+$/i.test(hex)) return;
    if (st.dir === undefined) st.dir = findTranscriptDir(this.projectsDir, sid) ?? null;
    const f = st.dir ? join(st.dir, sid, "subagents", `agent-${hex}.meta.json`) : "";
    if (!f || !existsSync(f)) { a.tries++; return; }
    a.confirmed = true;
    let meta: any = {};
    try { meta = JSON.parse(readFileSync(f, "utf8")) ?? {}; } catch {}
    const owner = st.owners.get(meta.toolUseId);
    if (owner && owner !== a.parent) { a.parent = owner; emit({ k: "parent", id: hex, parent: owner }); }
  }
}
