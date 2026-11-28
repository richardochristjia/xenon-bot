import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";

/** Turns bus events into notification rows (HANDOFF kinds waiting | error | success). */
export class Notifications {
  private last = new Map<string, string>(); // last status per ticket ref
  constructor(private db: DB, private bus: EventBus) {
    bus.on((e) => {
      if (e.type === "session.status") {
        const ref = this.ref(e.id);
        if (!ref) return;
        const prev = this.last.get(ref);
        this.last.set(ref, String(e.status));
        // one per entry into waiting_on_you: repeated Notification hooks do not stack
        if (e.status === "waiting_on_you" && prev !== "waiting_on_you") this.add("waiting", ref, "is waiting on you");
      } else if (e.type === "session.recovered") {
        const ref = this.ref(e.id);
        // keyed by ticket: the resume's own waiting_on_you must not add a second row, even when a fresh restart gives it a new session id
        if (!ref) return;
        if (e.resumed) this.last.set(ref, "waiting_on_you");
        this.add(e.resumed ? "waiting" : "error", ref, e.resumed ? "resumed after server restart" : "interrupted by server restart");
      } else if (e.type === "session.ended") {
        const ref = this.ref(e.id);
        if (!ref) return;
        this.last.delete(ref);
        if (e.failed) this.add("error", ref, "session ended without a PR");
      } else if (e.type === "draft.failed" && typeof e.ref === "string" && typeof e.message === "string") this.add("error", e.ref, e.message);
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
  markRead(id: number) {
    if (this.db.prepare("UPDATE notifications SET read = 1 WHERE id = ? AND read = 0").run(id).changes) this.bus.emit({ type: "notification.read", id });
  }
  markAllRead() {
    if (this.db.prepare("UPDATE notifications SET read = 1 WHERE read = 0").run().changes) this.bus.emit({ type: "notification.read_all" });
  }
}
