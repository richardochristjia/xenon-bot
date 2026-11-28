import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import type { Draft } from "./draft.ts";
import type { Sync } from "./sync.ts";
import type { Writeback } from "./writeback.ts";
import type { Sessions } from "./sessions.ts";
import { audit } from "./audit.ts";

type Res = { status: number; body: unknown };
const ok = (body: unknown = {}): Res => ({ status: 200, body });
const err = (status: number, error: string): Res => ({ status, body: { error } });

/** Gate 1 ticket API (HANDOFF §10). Returns null for paths it does not own. */
export class Tickets {
  constructor(private db: DB, private sync: Sync, private draft: Draft, private wb: Writeback, private sessions: Sessions, private bus: EventBus) {}

  get(ref: string) {
    const ticket = this.db.prepare("SELECT * FROM tickets WHERE ref = ?").get(ref);
    if (!ticket) return null;
    const draft = this.db.prepare("SELECT * FROM drafts WHERE ref = ?").get(ref) ?? null;
    const session = this.db.prepare("SELECT id, status, slot FROM sessions WHERE ref = ? ORDER BY started_at DESC LIMIT 1").get(ref) ?? null;
    return { ticket, draft, session, blockReason: this.sync.draftBlockReason() };
  }

  private markSeen(ref: string) {
    if (this.db.prepare("UPDATE tickets SET seen = 1 WHERE ref = ? AND seen = 0").run(ref).changes) {
      this.bus.emit({ type: "ticket.seen", ref });
    }
  }

  async handle(method: string, path: string, body: any): Promise<Res | null> {
    const m = path.match(/^\/api\/tickets\/([^/]+)(?:\/(prompt|draft|redraft|skip|comment|approve|seen))?$/);
    if (!m) return null;
    const [, ref, action] = m;
    const found = this.get(ref);
    if (!found) return err(404, "not_found");
    if (!action) return method === "GET" ? ok(found) : err(405, "method_not_allowed");
    if (action === "prompt" && method === "PUT") {
      if (typeof body.text !== "string") return err(400, "text required");
      this.db.prepare("UPDATE drafts SET prompt = ? WHERE ref = ?").run(body.text, ref);
      return ok();
    }
    if (method !== "POST") return err(405, "method_not_allowed");
    if (action === "seen") return (this.markSeen(ref), ok());
    if (action === "draft" || action === "redraft") {
      const reason = this.sync.draftBlockReason();
      if (reason) return err(409, reason);
      const t = found.ticket as any;
      if (t.milestone === "drafting") return err(409, "already drafting");
      this.markSeen(ref);
      void this.draft.draft(ref).catch(() => {}); // failure is reported on the event bus
      return ok({ milestone: "drafting" });
    }
    if (action === "approve") return this.sessions.approve(ref);
    if (action === "skip") {
      this.db.prepare("UPDATE tickets SET archived = 1 WHERE ref = ?").run(ref);
      audit(this.db, "owner", "skip", ref);
      return ok();
    }
    // comment: the owner's explicit "Post to Plane" click is the only write before Gate 1
    if (typeof body.text !== "string" || !body.text.trim()) return err(400, "text required");
    return ok({ writebackId: await this.wb.write(ref, "comment", { text: body.text }) });
  }
}
