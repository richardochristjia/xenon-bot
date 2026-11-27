import type { Config } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { Plane, PlaneError } from "./plane.ts";

export interface PlaneCheck {
  missingLabels: string[];
  foreignMembers: { id: string; display_name: string }[];
}

export class Sync {
  private busy = false;
  private timer?: NodeJS.Timeout;
  constructor(private db: DB, private cfg: Config, private plane: Plane, private bus: EventBus) {}

  /** Pull tickets, labels and members. Never drafts. */
  async sync(): Promise<{ ok: boolean; kind?: string }> {
    if (this.busy) return { ok: false, kind: "busy" };
    this.busy = true;
    this.bus.emit({ type: "sync.progress" });
    try {
      const [issues, labels, members] = [await this.plane.issues(), await this.plane.labels(), await this.plane.members()];
      this.upsert(issues);
      const check = this.planeCheck(labels, members);
      this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_sync', ?)").run(new Date().toISOString());
      this.bus.emit({ type: "sync.finished", count: issues.length, planeCheck: check });
      return { ok: true };
    } catch (e) {
      const kind = e instanceof PlaneError && e.code === "auth_error" ? "auth" : "error";
      this.bus.emit({ type: "sync.failed", kind, message: (e as Error).message });
      return { ok: false, kind };
    } finally { this.busy = false; }
  }

  private upsert(issues: Awaited<ReturnType<Plane["issues"]>>) {
    const now = new Date().toISOString();
    const find = this.db.prepare("SELECT ref FROM tickets WHERE ref = ?");
    const ins = this.db.prepare(
      `INSERT INTO tickets (ref, title, body_html, state, priority, labels, assignees, url, updated_at, first_seen_at, archived)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    const upd = this.db.prepare(
      `UPDATE tickets SET title=?, body_html=?, state=?, priority=?, labels=?, assignees=?, url=?, updated_at=?,
         archived = CASE WHEN ? = 1 OR (archived = 1 AND state NOT IN ('Done','Cancelled')) THEN 1 ELSE 0 END,
         changed_since_draft = CASE WHEN changed_since_draft = 1 OR COALESCE((
           SELECT CAST(strftime('%s', ?) AS INTEGER) > CAST(strftime('%s', d.ticket_updated_at) AS INTEGER)
           FROM drafts d WHERE d.ref = tickets.ref), 0) THEN 1 ELSE 0 END
       WHERE ref = ?`);
    this.db.exec("BEGIN");
    try {
      for (const i of issues) {
        const f = [i.title, i.body_html, i.state, i.priority ?? "none", JSON.stringify(i.labels ?? []),
          JSON.stringify(i.assignees ?? []), i.url, i.updated_at] as const;
        // archived=1 on a row whose previous state was open means the owner skipped it: keep it
        const archived = i.state === "Done" || i.state === "Cancelled" ? 1 : 0;
        if (find.get(i.reference)) upd.run(...f, archived, i.updated_at, i.reference);
        else ins.run(i.reference, ...f, now, archived);
      }
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }

  planeCheck(labels: string[], members: { id: string; display_name: string }[]): PlaneCheck {
    const check: PlaneCheck = {
      missingLabels: this.cfg.projects.map((p) => p.planeLabel).filter((l) => !labels.includes(l)),
      foreignMembers: members.filter((m) => !this.cfg.allowedPlaneUserIds.includes(m.id)),
    };
    this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('plane_check', ?)").run(JSON.stringify(check));
    return check;
  }

  lastCheck(): PlaneCheck | null {
    const r = this.db.prepare("SELECT value FROM settings WHERE key = 'plane_check'").get() as { value: string } | undefined;
    return r ? JSON.parse(r.value) : null;
  }

  /** Reason drafting/approving is blocked, or null. Unchecked counts as open: tickets only exist after a Sync. */
  draftBlockReason(): string | null {
    const c = this.lastCheck();
    return c?.foreignMembers.length
      ? `Frontend Work has members outside the allowed list: ${c.foreignMembers.map((m) => m.display_name).join(", ")}`
      : null;
  }

  /** Auto-sync is off by default; the timer only ever calls sync(). */
  startAutoSync() {
    if (!this.cfg.autoSync.enabled || this.timer) return;
    this.timer = setInterval(() => void this.sync(), this.cfg.autoSync.minutes * 60_000);
    this.timer.unref();
  }
  stopAutoSync() { clearInterval(this.timer); this.timer = undefined; }
}
