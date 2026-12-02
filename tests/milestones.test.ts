import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { EventBus } from "../src/server/events.ts";
import { Hooks } from "../src/server/hooks.ts";
import { Detectors } from "../src/server/detectors.ts";
import { Gitea } from "../src/server/gitea.ts";
import { Notifications } from "../src/server/notifications.ts";
import { Api } from "../src/server/api.ts";
import { Thumbnailer, publicUrl } from "../src/server/thumbnail.ts";

const cfg = validateConfig({
  ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")),
  projects: [{ planeLabel: "klip-frontend", repoPath: "/x", giteaRepo: "klip", baseBranch: "development", stack: "s", color: "#000" }],
});

function setup(milestone = "planning") {
  const wt = mkdtempSync(join(tmpdir(), "xenon-m-")), db = openDb(":memory:"), bus = new EventBus(), events: any[] = [];
  bus.on((e) => events.push(e));
  db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at,milestone) VALUES ('T-1','t','[\"klip-frontend\"]','t',?)").run(milestone);
  db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES ('s1','T-1',1,'working','tok',?,'t')").run(wt);
  const shots: string[] = [];
  const thumb = new Thumbnailer(join(wt, "data"), async (url) => void shots.push(url));
  const det = new Detectors(db, cfg, bus, thumb);
  const ms = () => (db.prepare("SELECT milestone m FROM tickets").get() as any).m as string;
  const page = (body: string) => { mkdirSync(join(wt, ".lavish"), { recursive: true }); writeFileSync(join(wt, ".lavish", "p.html"), body); };
  return { wt, db, bus, events, det, ms, page, shots };
}

describe("detectors", () => {
  it("plan page with Acceptance Criteria + Stop -> plan_ready", () => {
    const s = setup();
    s.page("<h2>Acceptance Criteria</h2>");
    s.db.prepare("UPDATE sessions SET last_event='Stop', status='waiting_on_you'").run();
    s.det.tick();
    expect(s.ms()).toBe("plan_ready");
  });

  it("plan page without Acceptance Criteria stays planning, and no Stop stays planning", () => {
    const s = setup();
    s.page("<h2>Questions</h2>");
    s.db.prepare("UPDATE sessions SET last_event='Stop', status='waiting_on_you'").run();
    s.det.tick();
    expect(s.ms()).toBe("planning");
    expect((s.db.prepare("SELECT status FROM sessions").get() as any).status).toBe("waiting_on_you");
    s.page("<h2>Acceptance Criteria</h2>");
    s.db.prepare("UPDATE sessions SET last_event='PreToolUse'").run();
    s.det.tick();
    expect(s.ms()).toBe("planning");
  });

  it(".plans/x/plan.md -> shipping", () => {
    const s = setup("plan_ready");
    mkdirSync(join(s.wt, ".plans", "x"), { recursive: true });
    writeFileSync(join(s.wt, ".plans", "x", "plan.md"), "# p");
    s.det.tick();
    expect(s.ms()).toBe("shipping");
  });

  it("Lavish URL in output -> review.opened, thumbnail of the local URL, public URL rewrite", async () => {
    const s = setup();
    await s.det.onOutput("s1", "\x1b[32mReview: http://127.0.0.1:43");
    await s.det.onOutput("s1", "87/r/abc ready\x1b[0m\n");
    const e = s.events.find((x) => x.type === "review.opened");
    expect(e).toMatchObject({ ref: "T-1", url: "https://lavish.xenon.example/r/abc", thumbnailUrl: "/api/thumbs/s1.png" });
    expect(s.shots).toEqual(["http://127.0.0.1:4387/r/abc"]);
    expect(publicUrl(cfg, "http://127.0.0.1:4387/x?y=1")).toBe("https://lavish.xenon.example/x?y=1");
    await s.det.onOutput("s1", "http://127.0.0.1:4387/r/abc again");
    expect(s.events.filter((x) => x.type === "review.opened")).toHaveLength(1);
  });
  it("only publishes the newest review capture for the current launch", async () => {
    const s = setup("plan_ready");
    s.page("<h2>Acceptance Criteria</h2>");
    const captured = new Map<string, () => void>();
    const thumb = new Thumbnailer(join(s.wt, "data"), (url) => new Promise((done) => captured.set(url, done)));
    const det = new Detectors(s.db, cfg, s.bus, thumb);
    const base = "http://127.0.0.1:4387/r/";
    const old = det.onOutput("s1", `${base}old `), newer = det.onOutput("s1", `${base}new `);
    captured.get(`${base}new`)!();
    await newer;
    captured.get(`${base}old`)!();
    await old;
    const stale = det.onOutput("s1", `${base}stale `);
    s.db.exec("UPDATE sessions SET slot_generation = 1");
    captured.get(`${base}stale`)!();
    await stale;
    expect(s.events.filter((e) => e.type === "review.opened").map((e) => e.url)).toEqual(["https://lavish.xenon.example/r/new"]);
    expect(JSON.parse(String(s.db.prepare("SELECT review FROM tickets").get()?.review))).toMatchObject({ sessionId: "s1", slotGeneration: 0 });
  });
});

describe("gitea", () => {
  const pull = (base: string, head = "xenon/T-1/fix") => ({ number: 7, title: "T", html_url: "http://g/pr/7", state: "open", merged: false, base: { ref: base }, head: { ref: head } });
  function stub(responses: any[]) {
    const calls: { url: string; method: string; body?: string }[] = [];
    const f = (async (url: string, init: any) => {
      calls.push({ url, method: init.method, body: init.body });
      return { ok: true, status: 200, json: async () => responses.shift() };
    }) as never;
    return { calls, f };
  }

  it("finds the PR by head prefix, flags wrongBase, and Retarget PATCHes {base}", async () => {
    const s = setup("shipping"), wbCalls: any[] = [];
    const { calls, f } = stub([[pull("main", "other/x"), pull("main")], { ...pull("development") }]);
    const g = new Gitea(s.db, cfg, "tok", s.bus, { write: async (...a: unknown[]) => (wbCalls.push(a), 1) } as never, f);
    await g.check("T-1");
    expect((s.db.prepare("SELECT action FROM audit").all() as any[]).some((a) => a.action.startsWith("gitea."))).toBe(true); // AC20
    const t = s.db.prepare("SELECT milestone, wrong_base, pr FROM tickets").get() as any;
    expect(t).toMatchObject({ milestone: "pr_open", wrong_base: 1 });
    expect(JSON.parse(t.pr)).toMatchObject({ number: 7, target: "main" });
    expect(wbCalls[0][1]).toBe("comment");
    expect(calls[0].url).toContain("/repos/ITPayroll/klip/pulls?state=open");
    const r = await g.retarget("T-1");
    expect(r.status).toBe(200);
    expect(calls[1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ base: "development" }) });
    expect(calls[1].url).toMatch(/\/repos\/ITPayroll\/klip\/pulls\/7$/);
    expect((s.db.prepare("SELECT wrong_base w FROM tickets").get() as any).w).toBe(0);
  });

  it("merged PR on Sync -> done and Plane state Done", async () => {
    const s = setup("pr_open"), wbCalls: any[] = [];
    s.db.prepare("UPDATE tickets SET pr = ?").run(JSON.stringify({ number: 7, state: "open" }));
    const { f } = stub([{ ...pull("development"), state: "closed", merged: true }]);
    const g = new Gitea(s.db, cfg, "tok", s.bus, { write: async (...a: unknown[]) => (wbCalls.push(a), 1) } as never, f);
    await g.syncMerged();
    expect(s.ms()).toBe("done");
    expect(wbCalls[0]).toEqual(["T-1", "state", { state: "Done" }]);
  });
});

describe("notifications", () => {
  it("session.recovered adds one row and suppresses the resume's waiting_on_you", () => {
    const s = setup(), n = new Notifications(s.db, s.bus);
    s.bus.emit({ type: "session.recovered", id: "s1", resumed: true });
    s.bus.emit({ type: "session.status", id: "s1", status: "waiting_on_you" });
    s.bus.emit({ type: "session.recovered", id: "s1", resumed: false });
    expect(n.list().map((x) => x.message).reverse()).toEqual(["T-1 resumed after server restart", "T-1 interrupted by server restart"]);
  });
  it("one notification per waiting_on_you, mark all read", () => {
    const s = setup(), hooks = new Hooks(s.db, s.bus), n = new Notifications(s.db, s.bus);
    for (const ev of ["Stop", "Notification", "Stop"]) hooks.handle("s1", "tok", { hook_event_name: ev });
    expect(n.list()).toHaveLength(1);
    expect(n.unread()).toBe(1);
    hooks.handle("s1", "tok", { hook_event_name: "UserPromptSubmit" });
    hooks.handle("s1", "tok", { hook_event_name: "Stop" });
    expect(n.list()).toHaveLength(2);
    expect(s.events.filter((e) => e.type === "notification.created")).toHaveLength(2);
    n.markAllRead();
    expect(n.unread()).toBe(0);
    expect(n.list().every((x) => x.read)).toBe(true);
  });
});

describe("subagent hooks", () => {
  it("SubagentStart and SubagentStop leave status alone, Stop still waits", () => {
    const s = setup(), hooks = new Hooks(s.db, s.bus), st = () => (s.db.prepare("SELECT status FROM sessions").get() as any).status;
    for (const ev of ["SubagentStart", "SubagentStop", "PostToolUseFailure"]) hooks.handle("s1", "tok", { hook_event_name: ev, agent_id: "a1" });
    expect(st()).toBe("working");
    hooks.handle("s1", "tok", { hook_event_name: "Stop" });
    expect(st()).toBe("waiting_on_you");
  });
});

describe("api state", () => {
  it("returns queue, sessions, notifications and capacity", () => {
    const s = setup(), n = new Notifications(s.db, s.bus);
    new Hooks(s.db, s.bus).handle("s1", "tok", { hook_event_name: "Stop" });
    const sync = { lastCheck: () => null, draftBlockReason: () => null, status: () => ({ syncing: false, banner: null }) };
    const st = new Api(s.db, cfg, s.bus, sync as never, {} as never, n, { giteaToken: false, claudeToken: false }).state() as any;
    expect(st.tickets[0]).toMatchObject({ ref: "T-1", waitingOnYou: true, sessionId: "s1" });
    expect(st.sessions[0].status).toBe("waiting_on_you");
    expect(st).toMatchObject({ unread: 1, capacity: { running: 1, queued: 0, max: 2 } });
  });
});
