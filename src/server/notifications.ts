import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";

/** Turns bus events into notification rows (HANDOFF kinds waiting | error | success). */
export class Notifications {
  private last = new Map<string, string>();
  constructor(private db: DB, private bus: EventBus) {
    bus.on((e) => {
      if (e.type === "session.status") {
        const prev = this.last.get(String(e.id));
        this.last.set(String(e.id), String(e.status));
        // one per entry into waiting_on_you: repeated Notification hooks do not stack
        if (e.status === "waiting_on_you" && prev !== "waiting_on_you") this.add("waiting", this.ref(e.id), "is waiting on you");
      } else if (e.type === "session.recovered") {
        const id = String(e.id);
        // the resume's own waiting_on_you must not add a second row
        if (e.resumed) this.last.set(id, "waiting_on_you");
        this.add(e.resumed ? "waiting" : "error", this.ref(id), e.resumed ? "resumed after server restart" : "interrupted by server restart");
      } else if (e.type === "session.ended" && e.failed) this.add("error", this.ref(e.id), "session ended without a PR");
      else if (e.type === "draft.failed" && typeof e.ref === "string" && typeof e.message === "string") this.add("error", e.ref, e.message);
      else if (e.type === "pr.opened") this.add("success", String(e.ref), "PR opened");
    });
  }

  private ref = (sid: unknown) => (this.db.prepare("SELECT ref FROM sessions WHERE id = ?").get(String(sid)) as any)?.ref as string | undefined;

  private add(kind: string, ref: string | undefined, text: string) {
    const message = ref ? `${ref} ${text}` : text, createdAt = new Date().toISOString();
    const id = Number(this.db.prepare("INSERT INTO notifications (kind, ref, message, created_at) VALUES (?,?,?,?)").run(kind, ref ?? null, message, createdAt).lastInsertRowid);
    this.bus.emit({ type: "notification.created", notification: { id, kind, ref, message, read: false, createdAt } });
  }

  list(limit = 50) {
    return (this.db.prepare("SELECT id, kind, ref, message, read, created_at createdAt FROM notifications ORDER BY id DESC LIMIT ?").all(limit) as any[])
      .map((n) => ({ ...n, read: !!n.read }));
  }
  unread = () => (this.db.prepare("SELECT COUNT(*) n FROM notifications WHERE read = 0").get() as any).n as number;
  markRead(id: number) { this.db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(id); }
  markAllRead() { this.db.prepare("UPDATE notifications SET read = 1 WHERE read = 0").run(); }
}
