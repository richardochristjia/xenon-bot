import type { Config } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import type { Writeback } from "./writeback.ts";
import { audit } from "./audit.ts";

type Fetch = typeof fetch;
interface PrInfo { number: number; title: string; url: string; target: string; state: "open" | "merged" | "closed" }

/** Gitea PR tracking: find the session's PR by head prefix, flag a wrong base, retarget, detect merges. */
export class Gitea {
  private timer?: NodeJS.Timeout;
  constructor(
    private db: DB, private cfg: Config, private token: string | undefined, private bus: EventBus,
    private wb: Pick<Writeback, "write">, private f: Fetch = fetch,
  ) {}

  private project(ref: string) {
    const t = this.db.prepare("SELECT labels FROM tickets WHERE ref = ?").get(ref) as any;
    return t && this.cfg.projects.find((p) => (JSON.parse(t.labels) as string[]).includes(p.planeLabel));
  }

  private async call(method: string, repo: string, path: string, body?: unknown): Promise<any> {
    const url = `${this.cfg.gitea.host.replace(/\/$/, "")}/api/v1/repos/${this.cfg.gitea.owner}/${repo}${path}`;
    let ok = false;
    try {
      const res = await this.f(url, {
        method, headers: { authorization: `token ${this.token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      ok = res.ok;
      if (!ok) throw new Error(`gitea ${res.status}`);
      return await res.json();
    } finally { audit(this.db, "xenon", `gitea.${method} ${path.split("?")[0]}`, repo, ok); }
  }

  private toPr(p: any): PrInfo {
    return { number: p.number, title: p.title, url: p.html_url, target: p.base?.ref, state: p.merged ? "merged" : p.state === "open" ? "open" : "closed" };
  }

  /** Looks for an open PR whose head ref starts with `xenon/<ref>/`; records it once. Never throws. */
  async check(ref: string): Promise<void> {
    const p = this.project(ref);
    if (!p || !this.token) return;
    try {
      const prs = (await this.call("GET", p.giteaRepo, "/pulls?state=open&limit=50")) as any[];
      const hit = prs.find((x) => String(x.head?.ref ?? "").startsWith(`xenon/${ref}/`));
      if (!hit) return;
      const pr = this.toPr(hit), wrongBase = pr.target !== p.baseBranch;
      const prev = this.db.prepare("SELECT pr FROM tickets WHERE ref = ?").get(ref) as any;
      this.db.prepare("UPDATE tickets SET pr = ?, wrong_base = ?, milestone = CASE WHEN milestone IN ('done','failed') THEN milestone ELSE 'pr_open' END WHERE ref = ?")
        .run(JSON.stringify(pr), wrongBase ? 1 : 0, ref);
      if (!prev?.pr) {
        this.bus.emit({ type: "pr.opened", ref, pr, wrongBase });
        void this.wb.write(ref, "comment", { text: `xenon: PR opened ${pr.url}` });
      }
    } catch { /* logged in audit; the next tick retries */ }
  }

  /** Active tickets without a PR yet, plus open ones whose base may have changed. */
  async pollAll() {
    const rows = this.db.prepare("SELECT ref FROM tickets WHERE milestone IN ('planning','plan_ready','shipping','pr_open') AND archived = 0").all() as any[];
    for (const r of rows) await this.check(r.ref);
  }

  start(ms = 15_000) { this.timer = setInterval(() => void this.pollAll(), ms); this.timer.unref(); }
  stop() { clearInterval(this.timer); }

  /** Retarget button: PATCH the PR's base back to the project's base branch. */
  async retarget(ref: string): Promise<{ status: number; body: unknown }> {
    const p = this.project(ref);
    const t = this.db.prepare("SELECT pr FROM tickets WHERE ref = ?").get(ref) as any;
    if (!p || !t?.pr) return { status: 404, body: { error: "no PR" } };
    const pr = JSON.parse(t.pr) as PrInfo;
    try {
      const upd = this.toPr(await this.call("PATCH", p.giteaRepo, `/pulls/${pr.number}`, { base: p.baseBranch }));
      this.db.prepare("UPDATE tickets SET pr = ?, wrong_base = 0 WHERE ref = ?").run(JSON.stringify(upd), ref);
      this.bus.emit({ type: "pr.updated", ref, pr: upd, wrongBase: false });
      return { status: 200, body: { pr: upd } };
    } catch (e) { return { status: 502, body: { error: (e as Error).message } }; }
  }

  /** Run after Sync: a merged PR moves the ticket to done and Plane to Done. */
  async syncMerged() {
    if (!this.token) return;
    const rows = this.db.prepare("SELECT ref, pr FROM tickets WHERE milestone = 'pr_open' AND pr IS NOT NULL").all() as any[];
    for (const r of rows) {
      const p = this.project(r.ref);
      if (!p) continue;
      try {
        const pr = this.toPr(await this.call("GET", p.giteaRepo, `/pulls/${JSON.parse(r.pr).number}`));
        if (pr.state === "open") continue;
        this.db.prepare("UPDATE tickets SET pr = ?, milestone = ? WHERE ref = ?").run(JSON.stringify(pr), pr.state === "merged" ? "done" : "pr_open", r.ref);
        if (pr.state === "merged") {
          this.bus.emit({ type: "ticket.updated", ref: r.ref, milestone: "done" });
          void this.wb.write(r.ref, "state", { state: "Done" });
        }
      } catch { /* next Sync retries */ }
    }
  }

  async reachable(): Promise<boolean> {
    try { return (await this.f(`${this.cfg.gitea.host.replace(/\/$/, "")}/api/v1/version`)).ok; } catch { return false; }
  }
}
