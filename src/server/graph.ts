import { homedir } from "node:os";
import { join } from "node:path";
import type { DB } from "./db.ts";
import { maskSecrets } from "./ask.ts";
import { toolLabel } from "./hooks.ts";
import { blocks, findTranscriptDir, loadSubagents, parse, stamp } from "./workflow.ts";
import { toolKey } from "../lib/graph-layout.ts";
import type { GCall, GNode, Graph } from "../lib/graph-layout.ts";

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
          t.calls++; t.last = at; t.caller = owner;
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
      id: a.hex, kind: "agent", parent: call?.owner ?? "lead", label: String(a.meta.description ?? call?.desc ?? "Helper").slice(0, 60),
      agentType: a.meta.agentType, model: shortModel(a.meta.pickedEffortModel ?? call?.model), skill: skills.get(a.hex),
      first: ts[0], last, state: done ? "done" : "working", stoppedAt: done ? last : undefined, calls: made.get(a.hex) ?? 0,
    });
  });
  lead.calls = made.get("lead") ?? 0; lead.skill = skills.get("lead");
  const sorted = [...calls.values()].sort((x, y) => x.at.localeCompare(y.at));
  for (const t of tools.values()) t.state = sorted.findLast((c) => c.tool === t.id)?.ok === false ? "failed" : "idle";
  return { live, nodes: [lead, mk({ id: "you", kind: "you", label: "you" }), ...agents, ...tools.values()], calls: sorted.slice(-200) };
}
