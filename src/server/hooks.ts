import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { timingSafeEqual } from "node:crypto";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { maskSecrets } from "./ask.ts";
import { LiveGraph } from "./graph.ts";

const EVENTS = ["UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop", "Notification", "SubagentStart", "SubagentStop", "SessionEnd"];

/** Writes the per-session `--settings` file: `tui: default` (inline renderer, so xterm keeps scrollback) and 9 command hooks that POST their stdin JSON back to us. */
export function writeSettings(dir: string, sid: string, token: string, port: number): string {
  mkdirSync(dir, { recursive: true });
  const command = `curl -s -m 2 -X POST -H 'X-Hook-Token: ${token}' --data-binary @- http://127.0.0.1:${port}/internal/hooks/${sid} >/dev/null 2>&1 || true`;
  const path = join(dir, `${sid}.settings.json`);
  writeFileSync(path, JSON.stringify({ tui: "default", hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: "command", command }] }]])) }), { mode: 0o600 });
  return path;
}

export function toolLabel(p: any): string | null {
  const t = p.tool_name;
  if (!t) return null;
  const i = p.tool_input ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  let l = t;
  if (t === "Bash" && str(i.command) !== undefined) l = `Bash: ${maskSecrets(i.command).slice(0, 40)}`;
  else if ((t === "Edit" || t === "Write") && str(i.file_path)) l = `Edit: ${basename(i.file_path)}`;
  else if (t === "Read" && str(i.file_path)) l = `Read: ${basename(i.file_path)}`;
  else if ((t === "Grep" || t === "Glob") && str(i.pattern)) l = `${t}: ${maskSecrets(i.pattern).slice(0, 40)}`;
  return maskSecrets(l);
}

export class Hooks {
  private graph: LiveGraph;
  constructor(private db: DB, private bus: EventBus, opts: { projectsDir?: string } = {}) { this.graph = new LiveGraph(bus, opts); }

  /** Returns the HTTP status for POST /internal/hooks/:sid. Unknown session and bad token both give 401. */
  handle(sid: string, token: string | undefined, p: any): number {
    const s = this.db.prepare("SELECT hook_token, ended_at, status FROM sessions WHERE id = ?").get(sid) as any;
    const a = Buffer.from(String(token ?? "")), b = Buffer.from(s?.hook_token ?? "");
    if (!s || a.length !== b.length || !timingSafeEqual(a, b)) return 401;
    if (s.ended_at) return 200; // late hook after the pty exited
    const ev = String(p?.hook_event_name ?? "");
    try { this.graph.hook(sid, p); } catch { /* graph must never break status */ }
    let status: string | null = null, tool: string | null = null;
    if (ev === "UserPromptSubmit") status = "working";
    else if (ev === "PreToolUse" || ev === "PostToolUse") { status = "working"; tool = toolLabel(p); }
    else if (ev === "Stop" || ev === "Notification") status = "waiting_on_you";
    else if (ev === "SessionEnd") status = "ended";
    if (!status) return 200;
    this.db.prepare("UPDATE sessions SET status = ?, current_tool = ?, last_event = ?, prompted = prompted OR ? WHERE id = ?").run(status, tool, ev, ev === "UserPromptSubmit" ? 1 : 0, sid);
    this.bus.emit({ type: "session.status", id: sid, status, currentTool: tool });
    return 200;
  }
}
