import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { publicUrl, type Thumbnailer } from "./thumbnail.ts";

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b./g;
const ACTIVE = "('working','waiting_on_you','idle')";

/** Reads `<wt>/.lavish/*.html`: does any page carry an Acceptance Criteria section (a plan, not questions)? */
export function hasPlanPage(wt: string): boolean {
  const dir = join(wt, ".lavish");
  try {
    return readdirSync(dir).some((f) => f.endsWith(".html") && readFileSync(join(dir, f), "utf8").includes("Acceptance Criteria"));
  } catch { return false; }
}

export function hasPlanFile(wt: string): boolean {
  const dir = join(wt, ".plans");
  try { return readdirSync(dir).some((d) => existsSync(join(dir, d, "plan.md"))); } catch { return false; }
}

export class Detectors {
  private tail = new Map<string, string>();
  private seen = new Set<string>();
  private pendingReview = new Map<string, string>();
  private timer?: NodeJS.Timeout;
  constructor(private db: DB, private cfg: Config, private bus: EventBus, private thumb: Thumbnailer) {}

  start(ms = 3000) { this.timer = setInterval(() => this.tick(), ms); this.timer.unref(); }
  stop() { clearInterval(this.timer); }

  private move(ref: string, from: string[], to: string): boolean {
    const r = this.db.prepare(`UPDATE tickets SET milestone = ? WHERE ref = ? AND milestone IN (${from.map(() => "?").join(",")})`).run(to, ref, ...from);
    if (Number(r.changes)) this.bus.emit({ type: "ticket.updated", ref, milestone: to });
    return !!Number(r.changes);
  }

  /** plan_ready: plan page + last hook event Stop. shipping: `.plans/*\/plan.md`. */
  tick() {
    const rows = this.db.prepare(`SELECT s.id, s.ref, s.worktree, s.last_event, s.slot_generation FROM sessions s WHERE s.status IN ${ACTIVE}`).all() as any[];
    for (const s of rows) {
      if (!s.worktree) continue;
      if (hasPlanFile(s.worktree)) { this.move(s.ref, ["planning", "plan_ready"], "shipping"); continue; }
      if (s.last_event === "Stop" && hasPlanPage(s.worktree)) {
        const t = this.db.prepare("SELECT milestone, review FROM tickets WHERE ref = ?").get(s.ref) as any;
        if (t?.milestone !== "planning") continue;
        const review = t.review && JSON.parse(t.review);
        if (review?.sessionId === s.id && review.slotGeneration === s.slot_generation) {
          this.db.prepare("UPDATE tickets SET review = ? WHERE ref = ?").run(JSON.stringify({ ...review, kind: "plan" }), s.ref);
        }
        this.move(s.ref, ["planning"], "plan_ready");
      }
    }
  }

  /** Feed pty output; the first Lavish URL per session+url opens a review. */
  async onOutput(sid: string, data: string) {
    const buf = ((this.tail.get(sid) ?? "") + data.replace(ANSI, "")).slice(-1024);
    this.tail.set(sid, buf);
    const base = this.cfg.lavish.localUrl.replace(/\/$/, "");
    const m = buf.match(new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\s"'<>)\\]]*`));
    if (!m) return;
    const getSession = () => this.db.prepare(`SELECT ref, worktree, slot_generation FROM sessions WHERE id = ? AND status IN ${ACTIVE}`).get(sid) as
      { ref: string; worktree: string | null; slot_generation: number } | undefined;
    const s = getSession();
    if (!s) return;
    const key = `${sid} ${s.slot_generation} ${m[0]}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.tail.set(sid, "");
    this.pendingReview.set(sid, key);
    let thumbnailUrl: string | null;
    try { thumbnailUrl = await this.thumb.take(sid, m[0]); }
    catch { thumbnailUrl = null; }
    if (this.pendingReview.get(sid) !== key) return;
    this.pendingReview.delete(sid);
    if (getSession()?.slot_generation !== s.slot_generation) return;
    const kind = s.worktree && hasPlanPage(s.worktree) ? "plan" : "questions";
    const review = { kind, url: publicUrl(this.cfg, m[0]), thumbnailUrl, openedAt: new Date().toISOString(), sessionId: sid, slotGeneration: s.slot_generation };
    this.db.prepare("UPDATE tickets SET review = ? WHERE ref = ?").run(JSON.stringify(review), s.ref);
    this.bus.emit({ type: "review.opened", sessionId: sid, ref: s.ref, kind, url: review.url, thumbnailUrl });
  }
}
