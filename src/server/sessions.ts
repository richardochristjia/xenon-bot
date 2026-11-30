import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { WebSocketServer } from "ws";
import type { Config, Project } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import type { Sync } from "./sync.ts";
import type { Writeback } from "./writeback.ts";
import type { RunHandle, SessionRunner } from "./runner.ts";
import { writeSettings } from "./hooks.ts";
import { audit } from "./audit.ts";
import { ensureWorktree } from "./worktree.ts";

const git = promisify(execFile);
const g = async (cwd: string, ...a: string[]) => (await git("git", ["-C", cwd, ...a])).stdout.trim();
const RUNNING = "('working','waiting_on_you','idle')";
const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b./g;

/** A ticket is finished once it has a PR or Plane says Done/Cancelled (same literals as sync.ts). */
export function ticketFinished(db: DB, ref: string): boolean {
  return !!db.prepare("SELECT 1 FROM tickets WHERE ref = ? AND (pr IS NOT NULL OR state IN ('Done','Cancelled'))").get(ref);
}

type Res = { status: number; body: unknown };
export class Blocked extends Error {}

/** Sync 1: bring the worktree to the fetched tip of origin/<base>, or refuse when it holds work. */
export async function syncWorktree(wt: string, base: string) {
  await g(wt, "fetch", "origin", base);
  if (await g(wt, "status", "--porcelain")) throw new Blocked("worktree has uncommitted changes");
  if (Number(await g(wt, "rev-list", "--count", `origin/${base}..HEAD`)) > 0) throw new Blocked("worktree has commits not on origin");
  await g(wt, "checkout", "--detach", `origin/${base}`);
}

/** Pick-tier config for approve-plan; hidden from git via info/exclude. */
export async function writeWorkflow(wt: string, base: string, ref: string) {
  mkdirSync(join(wt, ".agents"), { recursive: true });
  writeFileSync(join(wt, ".agents", "workflow.json"), JSON.stringify({ baseBranch: `origin/${base}`, branchPrefix: `xenon/${ref}/` }, null, 2));
  const common = await g(wt, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const exclude = join(common, "info", "exclude");
  mkdirSync(join(common, "info"), { recursive: true });
  const cur = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (!cur.split("\n").includes(".agents/workflow.json")) appendFileSync(exclude, `${cur && !cur.endsWith("\n") ? "\n" : ""}.agents/workflow.json\n`);
}

export class Sessions {
  private live = new Map<string, RunHandle>();
  /** refs between the capacity check and their sessions row (worktree prep is async) */
  private starting = new Set<string>();
  /** pty output listeners (Lavish URL detection); set by server wiring */
  onOutput = new Set<(sid: string, data: string) => void>();
  /** awaited before an exit is judged failed, so a PR created just before exit is seen */
  beforeEnd?: (ref: string) => Promise<void>;
  constructor(
    private db: DB, private cfg: Config, private sync: Sync, private wb: Writeback, private runner: SessionRunner,
    private bus: EventBus, private o: { dataDir: string; port: number },
    private prepare: (p: Project, ref: string) => Promise<string> = (p, ref) => ensureWorktree(cfg, p, ref),
  ) {}

  private running = () => (this.db.prepare(`SELECT COUNT(*) n FROM sessions WHERE status IN ${RUNNING}`).get() as any).n as number + this.starting.size;
  private project = (labels: string) => this.cfg.projects.find((p) => (JSON.parse(labels) as string[]).includes(p.planeLabel));

  async approve(ref: string): Promise<Res> {
    const t = this.db.prepare("SELECT * FROM tickets WHERE ref = ?").get(ref) as any;
    const d = this.db.prepare("SELECT * FROM drafts WHERE ref = ?").get(ref) as any;
    if (!t) return { status: 404, body: { error: "not_found" } };
    if (t.milestone !== "prompt_ready" || d?.kind !== "prompt" || !d.prompt?.trim()) return { status: 409, body: { error: "no approved-able prompt" } };
    const reason = this.sync.draftBlockReason();
    if (reason) return { status: 409, body: { error: reason } };
    if (t.queue_position) return { status: 200, body: { queuePosition: t.queue_position } };
    if (this.starting.has(ref)) return { status: 409, body: { error: "already starting" } };
    audit(this.db, "owner", "approve", ref);
    if (this.running() >= this.cfg.maxConcurrent) {
      const n = (this.db.prepare("SELECT COUNT(*) n FROM tickets WHERE queue_position IS NOT NULL").get() as any).n + 1;
      this.db.prepare("UPDATE tickets SET queue_position = ? WHERE ref = ?").run(n, ref);
      this.bus.emit({ type: "ticket.queued", ref, queuePosition: n });
      return { status: 200, body: { queuePosition: n } };
    }
    try { return { status: 200, body: { sessionId: await this.start(ref) } }; }
    catch (e) {
      if (e instanceof Blocked) return { status: 409, body: { error: e.message } };
      throw e;
    }
  }

  private async start(ref: string): Promise<string> {
    this.starting.add(ref);
    try {
      const t = this.db.prepare("SELECT labels FROM tickets WHERE ref = ?").get(ref) as any;
      const p = this.project(t.labels);
      if (!p) throw new Blocked("ticket has no registered label");
      const wt = await this.prepare(p, ref);
      await syncWorktree(wt, p.baseBranch);
      await writeWorkflow(wt, p.baseBranch, ref);
      // a Plane failure is logged and retried by Writeback; it must not delay or fail the session
      void (async () => {
        await this.wb.write(ref, "state", { state: "In Progress" });
        await this.wb.write(ref, "comment", { text: `xenon: started on branch prefix \`xenon/${ref}/\`` });
      })();
      return this.launch(ref, wt);
    } finally { this.starting.delete(ref); }
  }

  private launch(ref: string, wt: string, resumeSid?: string): string {
    const d = this.db.prepare("SELECT model, prompt FROM drafts WHERE ref = ?").get(ref) as any;
    const used = new Set((this.db.prepare(`SELECT slot FROM sessions WHERE status IN ${RUNNING}`).all() as any[]).map((r) => r.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    const sid = resumeSid ?? randomUUID(), token = randomBytes(24).toString("base64url"), now = new Date().toISOString();
    const settingsPath = writeSettings(join(this.o.dataDir, "sessions"), sid, token, this.o.port);
    const h = this.runner.start({
      sid, cwd: wt, settingsPath, model: d.model ?? "sonnet", ref, resume: !!resumeSid,
      prefill: resumeSid ? undefined : `/forge ${d.prompt}`,
    }, (code) => this.onExit(sid, code));
    // written only once the pty exists, so a failed spawn leaves the DB as it was. Both start waiting_on_you: the human presses Enter on the prefilled brief or types; UserPromptSubmit then sets working
    const { generation } = this.db.prepare("SELECT COALESCE(MAX(slot_generation), 0) + 1 AS generation FROM sessions").get() as { generation: number };
    if (resumeSid) this.db.prepare("UPDATE sessions SET status='waiting_on_you', slot=?, hook_token=?, ended_at=NULL, current_tool=NULL, exit_code=NULL, slot_generation=? WHERE id=?").run(slot, token, generation, sid);
    else this.db.prepare("INSERT INTO sessions (id, ref, slot, status, hook_token, worktree, started_at, wait_started_at, slot_generation) VALUES (?,?,?,'waiting_on_you',?,?,?,?,?)").run(sid, ref, slot, token, wt, now, now, generation);
    // a resume keeps milestones such as shipping; only a failed ticket goes back to planning
    this.db.prepare("UPDATE tickets SET milestone = CASE WHEN ? = 0 OR milestone = 'failed' THEN 'planning' ELSE milestone END, queue_position=NULL WHERE ref=?").run(resumeSid ? 1 : 0, ref);
    this.live.set(sid, h);
    h.onData((data) => {
      for (const f of this.onOutput) f(sid, data);
      const line = data.replace(ANSI, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
      if (line) this.bus.emit({ type: "session.preview", id: sid, line });
    });
    audit(this.db, "xenon", resumeSid ? "session.resume" : "session.start", sid);
    this.bus.emit({ type: "session.status", id: sid, status: "waiting_on_you", currentTool: null, slot });
    return sid;
  }

  private async onExit(sid: string, code: number) {
    const tail = this.live.get(sid)?.scrollback().slice(-65536) ?? null;
    this.live.delete(sid);
    const s = this.db.prepare("SELECT ref FROM sessions WHERE id = ?").get(sid) as any;
    if (this.beforeEnd) await this.beforeEnd(s.ref).catch(() => {});
    const t = this.db.prepare("SELECT milestone FROM tickets WHERE ref = ?").get(s.ref) as any;
    const failed = !ticketFinished(this.db, s.ref) && t.milestone !== "done";
    this.db.prepare("UPDATE sessions SET status=?, ended_at=?, scrollback_tail=?, current_tool=NULL, exit_code=? WHERE id=?")
      .run(failed ? "failed" : "ended", new Date().toISOString(), tail, Number.isInteger(code) ? code : null, sid);
    if (failed) this.db.prepare("UPDATE tickets SET milestone='failed' WHERE ref=?").run(s.ref);
    audit(this.db, "xenon", "session.stop", sid, !failed);
    this.bus.emit({ type: "session.ended", id: sid, exitCode: code, failed });
    void this.startNext();
  }

  /** Start queued tickets in position order while capacity is free. */
  async startNext() {
    while (this.running() < this.cfg.maxConcurrent) {
      const q = this.db.prepare("SELECT ref FROM tickets WHERE queue_position IS NOT NULL ORDER BY queue_position LIMIT 1").get() as any;
      if (!q) return;
      this.db.prepare("UPDATE tickets SET queue_position = queue_position - 1 WHERE queue_position IS NOT NULL").run();
      this.db.prepare("UPDATE tickets SET queue_position = NULL WHERE ref = ?").run(q.ref);
      try { await this.start(q.ref); }
      catch (e) { this.bus.emit({ type: "session.blocked", ref: q.ref, reason: (e as Error).message }); }
    }
  }

  /** Boot: rows left running by a previous server process cannot have a pty any more; resume them oldest first while slots are free. */
  recover() {
    const ids = (this.db.prepare(`SELECT id FROM sessions WHERE status IN ${RUNNING} ORDER BY started_at`).all() as any[]).map((r) => r.id as string);
    this.db.prepare(`UPDATE sessions SET status='interrupted', ended_at=? WHERE status IN ${RUNNING}`).run(new Date().toISOString());
    for (const id of ids) {
      const resumed = this.running() < this.cfg.maxConcurrent;
      // emitted first: the bus is synchronous, so Notifications must see it before the resume's waiting_on_you (matched by ticket, since a fresh restart gets a new id)
      this.bus.emit({ type: "session.recovered", id, resumed });
      if (!resumed) continue;
      try { this.resume(id); } catch { /* e.g. worktree gone: launch wrote nothing, so the row stays interrupted and boot continues */ }
    }
    void this.startNext();
  }

  /** Row in one of `statuses` that may be relaunched, with the guard shared by resume and restart. */
  private relaunchable(sid: string, statuses: string[]): { s?: any; err?: Res } {
    const s = this.db.prepare("SELECT ref, worktree, status, prompted FROM sessions WHERE id = ?").get(sid) as any;
    if (!s) return { err: { status: 404, body: { error: "not_found" } } };
    const busy = this.db.prepare(`SELECT 1 FROM sessions WHERE ref = ? AND status IN ${RUNNING}`).get(s.ref);
    if (!statuses.includes(s.status) || busy || this.running() >= this.cfg.maxConcurrent) return { err: { status: 409, body: { error: "not resumable" } } };
    return { s };
  }

  /** Owner stops a live session whose ticket is finished (PR, or Done/Cancelled in Plane); onExit then marks the row ended and starts the next queued ticket. */
  end(sid: string): Res {
    const s = this.db.prepare("SELECT ref, status FROM sessions WHERE id = ?").get(sid) as any;
    if (!s) return { status: 404, body: { error: "not_found" } };
    const h = this.live.get(sid);
    if (!h || !ticketFinished(this.db, s.ref) || !["working", "waiting_on_you", "idle"].includes(s.status)) return { status: 409, body: { error: "not endable" } };
    audit(this.db, "owner", "session.end", sid);
    h.kill();
    return { status: 200, body: { ok: true } };
  }

  /** Start over: a new conversation with the brief prefilled; the old row ends. */
  restart(sid: string): Res {
    const { s, err } = this.relaunchable(sid, ["failed", "interrupted"]);
    if (err) return err;
    const sessionId = this.launch(s.ref, s.worktree);
    // only after a successful launch, so a failed one leaves the old row resumable
    this.db.prepare("UPDATE sessions SET status='ended', ended_at=COALESCE(ended_at, ?) WHERE id=?").run(new Date().toISOString(), sid);
    return { status: 200, body: { sessionId } };
  }

  /** Continue the same conversation; a row Claude never got a prompt for has none, so it starts fresh. */
  resume(sid: string): Res {
    const { s, err } = this.relaunchable(sid, ["failed", "interrupted", "ended"]);
    if (err) return err;
    return s.prompted ? { status: 200, body: { sessionId: this.launch(s.ref, s.worktree, sid) } } : this.restart(sid);
  }

  async handle(method: string, path: string): Promise<Res | null> {
    const m = path.match(/^\/api\/sessions\/([^/]+)\/(restart|resume|end)$/);
    if (!m) return null;
    if (method !== "POST") return { status: 405, body: { error: "method_not_allowed" } };
    const [, sid, action] = m;
    return action === "restart" ? this.restart(sid) : action === "end" ? this.end(sid) : this.resume(sid);
  }

  /** `/ws/terminal/:id` after the caller authenticated: replay scrollback, then raw data both ways. */
  attachTerminal(wss: WebSocketServer, req: IncomingMessage, socket: Duplex, head: Buffer, sid: string, readOnly: boolean) {
    const h = this.live.get(sid);
    if (!h) { socket.write("HTTP/1.1 404 Not Found\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const back = h.scrollback();
      if (back) ws.send(back);
      const off = h.onData((d) => ws.readyState === ws.OPEN && ws.send(d));
      ws.on("message", (raw) => {
        if (readOnly) return; // viewers watch only: no keystrokes, no resize
        const s = raw.toString();
        try {
          const j = JSON.parse(s);
          if (j?.type === "resize" && j.cols > 0 && j.rows > 0) return h.resize(j.cols | 0, j.rows | 0);
        } catch { /* not JSON: plain keystrokes */ }
        h.write(s);
      });
      ws.on("close", off);
    });
  }
}
