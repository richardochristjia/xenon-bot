import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { audit } from "./audit.ts";
import type { Plane } from "./plane.ts";

export type WriteKind = "state" | "comment";
interface Payload { state?: string; text?: string }

/** The only path to a Plane write. Logs every attempt, retries once, then notifies. */
export class Writeback {
  constructor(private db: DB, private plane: Plane, private bus: EventBus, private retryMs = 5000) {}

  /** Resolves with the final row id; a failed write never throws (the session must keep running). */
  async write(ref: string, kind: WriteKind, payload: Payload): Promise<number> {
    let id = await this.attempt(ref, kind, payload);
    if (!this.ok(id)) {
      await new Promise((r) => setTimeout(r, this.retryMs));
      id = await this.attempt(ref, kind, payload);
      if (!this.ok(id)) this.fail(ref, kind);
    }
    return id;
  }

  /** Manual retry of a logged row (POST /api/writebacks/:id/retry). */
  async retry(id: number): Promise<number | null> {
    const r = this.db.prepare("SELECT ref, kind, payload FROM writebacks WHERE id = ?").get(id) as any;
    if (!r) return null;
    const next = await this.attempt(r.ref, r.kind, JSON.parse(r.payload));
    if (!this.ok(next)) this.fail(r.ref, r.kind);
    return next;
  }

  private ok = (id: number) => (this.db.prepare("SELECT ok FROM writebacks WHERE id = ?").get(id) as any).ok === 1;

  private async attempt(ref: string, kind: WriteKind, p: Payload): Promise<number> {
    let error: string | null = null;
    try {
      if (kind === "state") await this.plane.state(ref, p.state!);
      else await this.plane.comment(ref, p.text!);
    } catch (e) { error = (e as Error).message || "error"; }
    const id = Number(this.db.prepare("INSERT INTO writebacks (ref, kind, payload, ok, error, created_at) VALUES (?,?,?,?,?,?)")
      .run(ref, kind, JSON.stringify(p), error ? 0 : 1, error, new Date().toISOString()).lastInsertRowid);
    audit(this.db, "xenon", `plane.${kind}`, ref, !error);
    this.bus.emit({ type: "writeback", ref, id, ok: !error, error });
    return id;
  }

  private fail(ref: string, kind: WriteKind) {
    const message = `Plane ${kind} write failed for ${ref}`;
    this.db.prepare("INSERT INTO notifications (kind, ref, message, created_at) VALUES ('writeback_failed',?,?,?)")
      .run(ref, message, new Date().toISOString());
    this.bus.emit({ type: "notification.created", kind: "writeback_failed", ref, message });
  }
}
