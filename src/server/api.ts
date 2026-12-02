import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import type { Config } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import type { Sync } from "./sync.ts";
import type { Gitea } from "./gitea.ts";
import type { Notifications } from "./notifications.ts";
import { ticketFinished } from "./sessions.ts";
import { listAudit } from "./audit.ts";
import { expandHome } from "./config.ts";
import { plain } from "../lib/plane-text.ts";
import { readWorkflow } from "./workflow.ts";
import { readGraph } from "./graph.ts";
import { sortQueue, waitingOnYou, type QueueItem } from "../lib/domain.ts";

type Res = { status: number; body: unknown };
const ok = (body: unknown = {}): Res => ({ status: 200, body });
const j = (s: string | null | undefined) => (s ? JSON.parse(s) : null);

/** Read-side routes of HANDOFF §10 plus notifications, audit, settings and checks. Returns null for paths it does not own. */
export class Api {
  private previews = new Map<string, string>();
  constructor(
    private db: DB, private cfg: Config, bus: EventBus, private sync: Sync, private gitea: Gitea,
    private notes: Notifications, private conn: { giteaToken: boolean; claudeToken: boolean },
  ) {
    bus.on((e) => { if (e.type === "session.preview") this.previews.set(String(e.id), String(e.line)); });
  }

  private setting = (k: string) => (this.db.prepare("SELECT value FROM settings WHERE key = ?").get(k) as any)?.value as string | undefined;

  state() {
    const sess = this.db.prepare("SELECT id, ref, slot, status, current_tool, worktree, started_at, ended_at, wait_started_at, exit_code, slot_generation FROM sessions ORDER BY started_at DESC").all() as any[];
    const latest = new Map<string, any>();
    for (const s of sess) if (!latest.has(s.ref)) latest.set(s.ref, s);
    const rows = (archived: 0 | 1) => this.db.prepare("SELECT t.*, CASE WHEN t.milestone = 'needs_info' THEN d.plane_comment END AS draft_comment FROM tickets t LEFT JOIN drafts d ON t.ref = d.ref WHERE t.archived = ?").all(archived) as any[];
    const item = (t: any) => {
      const s = latest.get(t.ref), review = j(t.review);
      const item: QueueItem & Record<string, unknown> = {
        ref: t.ref, milestone: t.milestone, priority: t.priority ?? "none", updatedAt: t.updated_at ?? t.first_seen_at,
        session: s && { status: s.status, reviewWaiting: !!review && s.status === "waiting_on_you" },
      };
      Object.assign(item, {
        title: t.title, createdAt: t.created_at, seen: !!t.seen, excerpt: plain(t.body_html), draftComment: t.draft_comment, waitStartedAt: t.wait_started_at, planeState: t.state, labels: j(t.labels), url: t.url, queuePosition: t.queue_position,
        changedSinceDraft: !!t.changed_since_draft, pr: j(t.pr), wrongBase: !!t.wrong_base, review, sessionId: s?.id ?? null,
      });
      item.waitingOnYou = waitingOnYou(item);
      return item;
    };
    const tickets = rows(0).map(item);
    // shortcut: no limit on closed tickets, add a cap or paging when Done tickets pile up
    const closedTickets = rows(1).map((t) => ({ ...item(t), closed: t.state === "Done" || t.state === "Cancelled" ? t.state : "Skipped" }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const live = sess.filter((s) => ["working", "waiting_on_you", "idle"].includes(s.status));
    return {
      tickets: sortQueue(tickets),
      closedTickets,
      sessions: sess.map((s) => ({
        id: s.id, ticketRef: s.ref, slot: s.slot, status: s.status, currentTool: s.current_tool,
        lastOutputLine: this.previews.get(s.id) ?? "", worktreePath: s.worktree, startedAt: s.started_at, endedAt: s.ended_at,
        waitStartedAt: s.wait_started_at, exitCode: s.exit_code, slotGeneration: s.slot_generation,
      })),
      projects: this.projects(),
      connections: { planeCheck: this.sync.lastCheck(), planeBlocked: this.sync.draftBlockReason(), gitea: this.conn.giteaToken, claude: this.conn.claudeToken },
      notifications: this.notes.list(),
      unread: this.notes.unread(),
      capacity: { running: live.length, queued: tickets.filter((t) => t.queuePosition).length, max: this.cfg.maxConcurrent },
      ...this.sync.status(),
      lastSync: this.setting("last_sync") ?? null,
    };
  }

  private projects() { return this.cfg.projects.map((p) => ({ ...p, health: this.health(p) })); }

  private health(p: Config["projects"][number]) {
    return { repoFound: existsSync(expandHome(p.repoPath)), labelInPlane: !this.sync.lastCheck()?.missingLabels.includes(p.planeLabel) };
  }

  session(id: string) {
    const s = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as any;
    if (!s) return null;
    const t = this.db.prepare("SELECT pr, wrong_base, review FROM tickets WHERE ref = ?").get(s.ref) as any;
    const writebacks = this.db.prepare("SELECT id, kind, payload, ok, error, created_at at FROM writebacks WHERE ref = ? ORDER BY id DESC").all(s.ref);
    const { hook_token: _h, scrollback_tail: _s, ...pub } = s;
    return { session: pub, pr: j(t?.pr), wrongBase: !!t?.wrong_base, review: j(t?.review), writebacks, endable: ["working", "waiting_on_you", "idle"].includes(s.status) && ticketFinished(this.db, s.ref) };
  }

  /** Claude Code card: is the OAuth token set, and does `claude --version` run. */
  private claude(): Promise<{ tokenSet: boolean; version: string | null }> {
    return new Promise((done) => execFile("claude", ["--version"], { timeout: 5000 }, (e, out) => done({ tokenSet: this.conn.claudeToken, version: e ? null : out.trim() })));
  }

  async handle(method: string, path: string, body: any): Promise<Res | null> {
    if (path === "/api/notifications") return method === "GET" ? ok({ notifications: this.notes.list(), unread: this.notes.unread() }) : null;
    if (path === "/api/notifications/read-all" && method === "POST") return (this.notes.markAllRead(), ok());
    const n = path.match(/^\/api\/notifications\/(\d+)\/read$/);
    if (n && method === "POST") return (this.notes.markRead(Number(n[1])), ok());
    if (path === "/api/audit" && method === "GET") return ok({ audit: listAudit(this.db) });
    const s = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (s && method === "GET") { const r = this.session(s[1]); return r ? ok(r) : { status: 404, body: { error: "not_found" } }; }
    const wf = path.match(/^\/api\/sessions\/([^/]+)\/workflow$/);
    if (wf && method === "GET") { const r = readWorkflow(this.db, wf[1]); return r ? ok(r) : { status: 404, body: { error: "not_found" } }; }
    const gr = path.match(/^\/api\/sessions\/([^/]+)\/graph$/);
    if (gr && method === "GET") { const r = readGraph(this.db, gr[1]); return r ? ok(r) : { status: 404, body: { error: "not_found" } }; }
    const rt = path.match(/^\/api\/tickets\/([^/]+)\/retarget$/);
    if (rt && method === "POST") return this.gitea.retarget(rt[1]);
    if (path === "/api/projects" && method === "GET") return ok({ projects: this.projects() });
    if (path === "/api/checks" && method === "POST") {
      return ok({ projects: this.cfg.projects.map((p) => ({ planeLabel: p.planeLabel, ...this.health(p) })), giteaReachable: await this.gitea.reachable(), planeCheck: this.sync.lastCheck(), claude: await this.claude() });
    }
    if (path === "/api/settings") {
      if (method === "GET") return ok({ maxConcurrent: this.cfg.maxConcurrent, autoSync: this.cfg.autoSync, lavish: this.cfg.lavish, ui: j(this.setting("ui")) ?? {} });
      if (method === "PUT") {
        if (!body || typeof body.ui !== "object") return { status: 400, body: { error: "ui object required" } };
        this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ui', ?)").run(JSON.stringify(body.ui));
        return ok();
      }
    }
    return null;
  }
}
