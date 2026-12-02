import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { Api } from "../src/server/api.ts";
import { EventBus } from "../src/server/events.ts";
import { FakePty } from "../src/server/fixture.ts";
import { Hooks } from "../src/server/hooks.ts";
import { Notifications } from "../src/server/notifications.ts";
import { HostRunner, sanitizeBrief } from "../src/server/runner.ts";
import { Sessions } from "../src/server/sessions.ts";
import { listAudit } from "../src/server/audit.ts";
import { viewerBlock } from "../src/server/auth.ts";

const sh = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tmp = () => mkdtempSync(join(tmpdir(), "xenon-s-"));
const wait = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); };

/** origin (bare) + main checkout + a second clone to push new commits from. */
function repos() {
  const root = tmp(), origin = join(root, "origin.git"), main = join(root, "main"), other = join(root, "other");
  sh(root, "init", "-q", "--bare", "-b", "development", origin);
  sh(root, "clone", "-q", origin, main);
  for (const d of [main]) { sh(d, "config", "user.email", "t@t"); sh(d, "config", "user.name", "t"); }
  writeFileSync(join(main, "a.txt"), "1");
  sh(main, "add", "."); sh(main, "commit", "-qm", "one"); sh(main, "push", "-q", "origin", "development");
  sh(root, "clone", "-q", origin, other);
  sh(other, "config", "user.email", "t@t"); sh(other, "config", "user.name", "t");
  const push = (name: string) => { writeFileSync(join(other, name), "x"); sh(other, "add", "."); sh(other, "commit", "-qm", name); sh(other, "push", "-q", "origin", "development"); return sh(other, "rev-parse", "HEAD"); };
  return { root, main, push };
}

function setup(maxConcurrent = 2, block: string | null = null) {
  const r = repos();
  const cfg = validateConfig({
    ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), maxConcurrent, worktreeRoot: join(r.root, "wt"),
    projects: [{ planeLabel: "klip-frontend", repoPath: r.main, giteaRepo: "klip", baseBranch: "development", stack: "s", color: "#000" }],
  });
  const db = openDb(":memory:"), bus = new EventBus(), events: any[] = [], ptys: FakePty[] = [], spawned: any[] = [], wbCalls: any[] = [];
  bus.on((e) => events.push(e));
  const spawn = (file: string, args: string[], opts: any) => { const p = new FakePty(); ptys.push(p); spawned.push({ file, args, opts }); return p; };
  const runner = new HostRunner(spawn as never, { PATH: "/bin", HOME: "/h", ANTHROPIC_API_KEY: "secret", GITEA_TOKEN: "g", OTHER: "x" });
  const wb = { write: async (...a: unknown[]) => (wbCalls.push(a), 1) };
  const sessions = new Sessions(db, cfg, { draftBlockReason: () => block } as never, wb as never, runner, bus, { dataDir: join(r.root, "data"), port: 4600 });
  const ticket = (ref: string, over: { milestone?: string; state?: string; archived?: number; pr?: string } = {}) => {
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at,milestone,state,archived,pr) VALUES (?,?,?,?,?,?,?,?)").run(ref, ref, '["klip-frontend"]', "t", over.milestone ?? "prompt_ready", over.state ?? null, over.archived ?? 0, over.pr ?? null);
    db.prepare("INSERT INTO drafts (ref,kind,skill,model,prompt,created_at) VALUES (?,?,?,?,?,?)").run(ref, "prompt", "forge", "opus", `do ${ref}`, "t");
  };
  const row = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as any;
  return { ...r, cfg, db, bus, events, ptys, spawned, wbCalls, runner, sessions, ticket, row };
}

describe("approve flow", () => {
  it("sync 1 checks out the fresh origin tip, hides workflow.json, leaves the main checkout alone (AC6)", async () => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    const mainHead = sh(s.main, "rev-parse", "HEAD");
    // draft-time worktree exists, then origin moves on
    const wt = join(s.root, "wt", "klip", "FRONTENDWO-1");
    sh(s.main, "fetch", "-q", "origin"); sh(s.main, "worktree", "add", "-q", "--detach", wt, "origin/development");
    const tip = s.push("b.txt");
    const r = await s.sessions.approve("FRONTENDWO-1");
    expect(r.status).toBe(200);
    expect(sh(wt, "rev-parse", "HEAD")).toBe(tip);
    expect(JSON.parse(readFileSync(join(wt, ".agents/workflow.json"), "utf8"))).toEqual({ baseBranch: "origin/development", branchPrefix: "xenon/FRONTENDWO-1/" });
    expect(sh(wt, "status", "--porcelain")).toBe("");
    expect(sh(s.main, "rev-parse", "HEAD")).toBe(mainHead);
    expect(s.row("SELECT milestone m FROM tickets").m).toBe("planning");
    await wait(() => s.wbCalls.length === 2);
    expect(s.wbCalls).toEqual([["FRONTENDWO-1", "state", { state: "In Progress" }], ["FRONTENDWO-1", "comment", { text: expect.stringContaining("xenon/FRONTENDWO-1/") }]]);
  });

  it("refuses a dirty worktree or one with local commits, and a blocked Plane check", async () => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    const wt = join(s.root, "wt", "klip", "FRONTENDWO-1");
    sh(s.main, "worktree", "add", "-q", "--detach", wt, "origin/development");
    writeFileSync(join(wt, "dirty.txt"), "x");
    expect((await s.sessions.approve("FRONTENDWO-1")).status).toBe(409);
    sh(wt, "add", "."); sh(wt, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "local");
    expect(await s.sessions.approve("FRONTENDWO-1")).toMatchObject({ status: 409, body: { error: expect.stringContaining("commits") } });
    expect(s.spawned).toHaveLength(0);
    expect(s.wbCalls).toHaveLength(0);
    const b = setup(2, "foreign member");
    b.ticket("FRONTENDWO-1");
    expect(await b.sessions.approve("FRONTENDWO-1")).toMatchObject({ status: 409, body: { error: "foreign member" } });
  });

  it("spawns claude with session id, settings (6 hooks), model, no argv prompt and the exact env (AC9)", async () => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    const r: any = await s.sessions.approve("FRONTENDWO-1");
    const { file, args, opts } = s.spawned[0];
    expect(file).toBe("claude");
    expect(args.slice(0, 2)).toEqual(["--session-id", r.body.sessionId]);
    expect(args.slice(4)).toEqual(["--model", "opus", "-n", "FRONTENDWO-1"]); // no prompt in argv (AC4)
    const settings = JSON.parse(readFileSync(args[3], "utf8"));
    expect(settings.tui).toBe("default"); // inline renderer: xterm keeps its own scrollback
    expect(Object.keys(settings.hooks)).toEqual(["UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop", "Notification", "SubagentStart", "SubagentStop", "SessionEnd"]);
    expect(opts.env).toEqual({ TERM: "xterm-256color", PATH: "/bin", HOME: "/h", GITEA_TOKEN: "g" });
  });
});

describe("prefill (AC4-AC8)", () => {
  const PASTE_ON = "\x1b[?2004h";
  const start = async (brief = "do FRONTENDWO-1") => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    s.db.prepare("UPDATE drafts SET prompt = ?").run(brief);
    await s.sessions.approve("FRONTENDWO-1");
    return s;
  };
  it("writes /forge then the bracketed-paste brief after ?2004h, once, never \\r", async () => {
    const s = await start();
    expect(s.ptys[0].written).toEqual([]);
    s.ptys[0].emit(PASTE_ON);
    s.ptys[0].emit(PASTE_ON);
    expect(s.ptys[0].written).toEqual(["/forge ", "\x1b[200~do FRONTENDWO-1\x1b[201~"]);
    expect(s.ptys[0].written.join("")).not.toContain("\r");
  });
  it("sanitises the brief: ESC, CR and C1 removed, newline and tab kept", async () => {
    const s = await start("a\x1b[201~\rb\n\tc\x85d\x7f");
    s.ptys[0].emit(PASTE_ON);
    expect(s.ptys[0].written[1]).toBe("\x1b[200~a[201~b\n\tcd\x1b[201~");
    expect(sanitizeBrief("x\x00\x1b\r\x9fy\n\t")).toBe("xy\n\t");
  });
  it("skips the prefill on resume", async () => {
    const s = await start();
    const sid = s.row("SELECT id FROM sessions").id;
    s.db.prepare("UPDATE sessions SET prompted=1").run();
    s.sessions.recover();
    s.ptys[1].emit(PASTE_ON);
    expect(s.ptys[1].written).toEqual([]);
    expect(s.row("SELECT status FROM sessions WHERE id=?", sid).status).toBe("waiting_on_you");
  });
});

describe("cap and queue (AC8)", () => {
  it("queues beyond maxConcurrent with positions and starts in order on exit", async () => {
    const s = setup(1);
    for (const n of [1, 2, 3]) s.ticket(`FRONTENDWO-${n}`);
    expect((await s.sessions.approve("FRONTENDWO-1")).body).toHaveProperty("sessionId");
    expect((await s.sessions.approve("FRONTENDWO-2")).body).toEqual({ queuePosition: 1 });
    expect((await s.sessions.approve("FRONTENDWO-3")).body).toEqual({ queuePosition: 2 });
    expect(s.spawned).toHaveLength(1);
    s.ptys[0].exit(1);
    await wait(() => s.spawned.length === 2);
    expect(s.spawned[1].args).toContain("FRONTENDWO-2");
    expect(s.row("SELECT queue_position q FROM tickets WHERE ref='FRONTENDWO-3'").q).toBe(1);
    expect(s.row("SELECT status, exit_code, wait_started_at FROM sessions WHERE ref='FRONTENDWO-1'")).toEqual({ status: "failed", exit_code: 1, wait_started_at: null });
    expect(s.row("SELECT slot_generation g FROM sessions WHERE ref='FRONTENDWO-2'").g).toBe(2); // exit without PR
    s.ptys[1].exit(0);
    await wait(() => s.spawned.length === 3);
    expect((listAudit(s.db) as any[]).map((r) => r.action)).toEqual(expect.arrayContaining(["approve", "session.start", "session.stop"])); // AC20
    expect(s.spawned[2].args).toContain("FRONTENDWO-3");
  });
});

describe("parallel approvals (AC8)", () => {
  it("counts sessions still starting against maxConcurrent", async () => {
    const s = setup(1);
    s.ticket("FRONTENDWO-1"); s.ticket("FRONTENDWO-2");
    const r = await Promise.all([s.sessions.approve("FRONTENDWO-1"), s.sessions.approve("FRONTENDWO-2")]);
    expect(r.map((x) => x.body)).toEqual([{ sessionId: expect.any(String) }, { queuePosition: 1 }]);
    expect(s.row("SELECT COUNT(*) n FROM sessions").n).toBe(1);
  });
  for (const cap of [1, 2]) it(`a second approve of a starting ref gets 409 (cap ${cap})`, async () => {
    const s = setup(cap);
    s.ticket("FRONTENDWO-1");
    const r = await Promise.all([s.sessions.approve("FRONTENDWO-1"), s.sessions.approve("FRONTENDWO-1")]);
    expect(r.map((x) => x.status)).toEqual([200, 409]);
    expect(s.row("SELECT COUNT(*) n FROM sessions").n).toBe(1);
  });
});

describe("hooks (AC10)", () => {
  it("maps events to status and tool, and rejects a wrong token", async () => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    const sid = ((await s.sessions.approve("FRONTENDWO-1")).body as any).sessionId as string;
    const hooks = new Hooks(s.db, s.bus), token = s.row("SELECT hook_token t FROM sessions").t;
    const post = (p: object, t = token) => hooks.handle(sid, t, p);
    expect(post({ hook_event_name: "Stop" }, "wrong")).toBe(401);
    expect(hooks.handle("nope", token, {})).toBe(401);
    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you"); // AC8: waits for Enter
    expect(post({ hook_event_name: "UserPromptSubmit" })).toBe(200);
    expect(s.row("SELECT status, wait_started_at FROM sessions")).toEqual({ status: "working", wait_started_at: null });
    expect(post({ hook_event_name: "Stop" })).toBe(200);
    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you");
    expect(s.row("SELECT wait_started_at FROM sessions").wait_started_at).toMatch(/Z$/);
    s.db.prepare("UPDATE sessions SET wait_started_at = 'unchanged'").run();
    post({ hook_event_name: "Notification" });
    expect(s.row("SELECT wait_started_at FROM sessions").wait_started_at).toBe("unchanged");
    post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "x".repeat(60) } });
    expect(s.row("SELECT status, current_tool t FROM sessions")).toMatchObject({ status: "working", t: `Bash: ${"x".repeat(40)}` });
    post({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "/a/b/c.ts" } });
    expect(s.row("SELECT current_tool t FROM sessions").t).toBe("Edit: c.ts");
    post({ hook_event_name: "PreToolUse", tool_name: "Grep" });
    expect(s.row("SELECT current_tool t FROM sessions").t).toBe("Grep");
    post({ hook_event_name: "Notification" });
    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you");
    post({ hook_event_name: "SessionEnd" });
    expect(s.row("SELECT status FROM sessions").status).toBe("ended");
    expect(s.events.filter((e) => e.type === "session.status").length).toBeGreaterThan(5);
  });
});

describe("terminal fallback", () => {
  it("never writes or acknowledges a generic, concurrent, stale or unavailable HTTP reply", async () => {
    const s = setup(), notes = new Notifications(s.db, s.bus);
    s.ticket("FRONTENDWO-1");
    const sid = ((await s.sessions.approve("FRONTENDWO-1")).body as { sessionId: string }).sessionId;
    const send = (id: string) => s.sessions.handle("POST", `/api/sessions/${id}/input`);
    s.ptys[0].emit("Apply changes? [y/n]"); // unstructured output is not a trusted interaction
    expect(await Promise.all([send(sid), send(sid), send("unavailable")])).toEqual([null, null, null]);
    expect(s.ptys[0].written).toEqual([]);
    expect(notes.list()).toMatchObject([{ kind: "waiting", read: false }]);
    s.ptys[0].exit(1);
    const restart = s.sessions.restart(sid);
    expect(restart.status).toBe(200);
    expect(await send(sid)).toBeNull();
    expect(s.ptys.map((p) => p.written)).toEqual([[], []]);
    expect(notes.list().map((n) => [n.kind, n.read])).toEqual([["waiting", false], ["error", false], ["waiting", false]]);
  });

  it.each([[false, ["ls\r"], [100, 30]], [true, [], [0, 0]]])("replays scrollback, readOnly=%s: input %j, size %j", async (readOnly, written, size) => {
    const s = setup();
    s.ticket("FRONTENDWO-1");
    const sid = ((await s.sessions.approve("FRONTENDWO-1")).body as any).sessionId;
    s.ptys[0].emit("hello\r\nworld");
    const wss = new WebSocketServer({ noServer: true }), http = createServer();
    http.on("upgrade", (req, sock, head) => s.sessions.attachTerminal(wss, req, sock, head, req.url!.slice(1), readOnly));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const ws = new WebSocket(`ws://127.0.0.1:${(http.address() as any).port}/${sid}`);
    const got: string[] = [];
    ws.on("message", (m) => got.push(m.toString()));
    await new Promise((r) => ws.on("open", r));
    await wait(() => got.length >= 1);
    expect(got[0]).toBe("hello\r\nworld");
    ws.send("ls\r");
    ws.send(JSON.stringify({ type: "resize", cols: 100, rows: 30 }));
    if (!readOnly) await wait(() => s.ptys[0].size[0] === 100);
    else await new Promise((r) => setTimeout(r, 100)); // nothing to wait for: the input must never arrive
    expect(s.ptys[0].written).toEqual(written);
    expect(s.ptys[0].size).toEqual(size);
    s.ptys[0].emit("more");
    await wait(() => got.includes("more"));
    expect(got).toContain("more"); // live output reaches viewers too
    ws.close(); http.close();
  });
});

describe("recovery and resume", () => {
  const running = async (s: ReturnType<typeof setup>, n: number, prompted = 1) => {
    for (let i = 1; i <= n; i++) { s.ticket(`FRONTENDWO-${i}`); await s.sessions.approve(`FRONTENDWO-${i}`); }
    s.db.prepare("UPDATE sessions SET prompted=?, started_at=ref").run(prompted); // deterministic start order
    return (s.db.prepare("SELECT id FROM sessions ORDER BY ref").all() as any[]).map((r) => r.id as string);
  };
  const post = (s: ReturnType<typeof setup>, sid: string, a = "resume") => s.sessions.handle("POST", `/api/sessions/${sid}/${a}`);

  it("1: resumes prompted rows with --resume up to the cap", async () => {
    const s = setup(), ids = await running(s, 2);
    s.sessions.recover();
    expect(s.spawned.slice(2).map((p) => p.args.slice(0, 2))).toEqual(ids.map((id) => ["--resume", id]));
    expect(s.row("SELECT COUNT(*) n FROM sessions WHERE status='interrupted'").n).toBe(0);
    expect(existsSync(s.spawned[2].args[3])).toBe(true);
  });
  it("2: an unprompted row restarts fresh with the prefill and ends the old row", async () => {
    const s = setup(), [sid] = await running(s, 1, 0);
    s.sessions.recover();
    expect(s.spawned[1].args).toContain("--session-id");
    expect(s.spawned.every((p) => !p.args.includes("--resume"))).toBe(true);
    s.ptys[1].emit("\x1b[?2004h");
    expect(s.ptys[1].written.join("")).toContain("do FRONTENDWO-1");
    expect(s.row("SELECT status FROM sessions WHERE id=?", sid).status).toBe("ended");
  });
  it("3: only the oldest rows resume when over the cap", async () => {
    const s = setup(), ids = await running(s, 2);
    s.db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-3','t','[]','t')").run();
    s.db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at,prompted) VALUES ('zz','T-3',3,'working','k','/x','zzz',1)").run();
    s.sessions.recover();
    expect(s.spawned.slice(2).map((p) => p.args[1])).toEqual(ids);
    expect(s.row("SELECT status FROM sessions WHERE id='zz'").status).toBe("interrupted");
  });
  it("4: queued tickets start after recovery fills what it can", async () => {
    const s = setup(2), [sid] = await running(s, 1);
    s.ticket("FRONTENDWO-9");
    s.db.prepare("UPDATE tickets SET queue_position=1 WHERE ref='FRONTENDWO-9'").run();
    s.sessions.recover();
    await wait(() => s.spawned.length === 3);
    expect(s.spawned[1].args.slice(0, 2)).toEqual(["--resume", sid]);
    expect(s.spawned[2].args).toContain("FRONTENDWO-9");
  });
  it("5: failed prompted row resumes as waiting_on_you and planning", async () => {
    const s = setup(), [sid] = await running(s, 1);
    s.ptys[0].exit(1);
    await wait(() => s.row("SELECT status FROM sessions").status === "failed");
    expect(s.row("SELECT milestone m FROM tickets").m).toBe("failed");
    expect((await post(s, sid))?.status).toBe(200);
    expect(s.spawned[1].args.slice(0, 2)).toEqual(["--resume", sid]);
    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you");
    expect(s.row("SELECT milestone m FROM tickets").m).toBe("planning");
  });
  it("10: one notification per interrupted session at boot", async () => {
    const s = setup(1), ids = await running(s, 1);
    s.ticket("FRONTENDWO-2");
    s.db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at,prompted) VALUES ('zz','FRONTENDWO-2',3,'working','k','/x','zzz',1)").run();
    const n = new Notifications(s.db, s.bus);
    s.sessions.recover();
    expect(n.list().map((x) => x.message).sort()).toEqual(["FRONTENDWO-1 resumed after server restart", "FRONTENDWO-2 interrupted by server restart"]);
    expect(ids).toHaveLength(1);
  });
  it("11: a relaunch whose spawn throws leaves prompted and unprompted rows interrupted", async () => {
    const s = setup(), [a, b] = await running(s, 2);
    s.db.prepare("UPDATE sessions SET prompted=0 WHERE id=?").run(b);
    vi.spyOn(s.runner, "start").mockImplementation(() => { throw new Error("spawn failed"); });
    s.sessions.recover();
    expect(s.db.prepare("SELECT id, status FROM sessions ORDER BY ref").all()).toEqual([{ id: a, status: "interrupted" }, { id: b, status: "interrupted" }]);
  });
  it("12: Start over whose launch throws keeps the old row interrupted", async () => {
    const s = setup(), [sid] = await running(s, 1);
    s.db.prepare("UPDATE sessions SET status='interrupted'").run();
    vi.spyOn(s.runner, "start").mockImplementation(() => { throw new Error("spawn failed"); });
    expect(() => s.sessions.restart(sid)).toThrow("spawn failed");
    expect(s.db.prepare("SELECT id, status FROM sessions").all()).toEqual([{ id: sid, status: "interrupted" }]);
  });
  it("13: an unprompted row at boot gives exactly one notification (AC5)", async () => {
    const s = setup();
    await running(s, 1, 0);
    const n = new Notifications(s.db, s.bus);
    s.sessions.recover();
    expect(n.list().map((x) => x.message)).toEqual(["FRONTENDWO-1 resumed after server restart"]);
  });
  it("6: a shipping milestone survives resume", async () => {
    const s = setup(), [sid] = await running(s, 1);
    s.db.prepare("UPDATE sessions SET status='interrupted'").run();
    s.db.prepare("UPDATE tickets SET milestone='shipping'").run();
    expect((await post(s, sid))?.status).toBe(200);
    expect(s.row("SELECT milestone m FROM tickets").m).toBe("shipping");
  });
  it("7: live and no-slot rows give 409", async () => {
    const s = setup(1), [sid] = await running(s, 1);
    expect((await post(s, sid))?.status).toBe(409); // live
    s.db.prepare("UPDATE sessions SET status='failed'").run();
    s.ticket("FRONTENDWO-2");
    await s.sessions.approve("FRONTENDWO-2"); // takes the only slot
    expect((await post(s, sid))?.status).toBe(409);
  });
  it("8: UserPromptSubmit sets prompted, other hooks do not", async () => {
    const s = setup(), [sid] = await running(s, 1, 0);
    const tok = s.row("SELECT hook_token t FROM sessions").t, h = new Hooks(s.db, s.bus);
    h.handle(sid, tok, { hook_event_name: "Notification" });
    expect(s.row("SELECT prompted p FROM sessions").p).toBe(0);
    h.handle(sid, tok, { hook_event_name: "UserPromptSubmit" });
    expect(s.row("SELECT prompted p FROM sessions").p).toBe(1);
  });
  it("9: Start over on a failed row makes a new row with the prefill and ends the old one", async () => {
    const s = setup(), [sid] = await running(s, 1);
    s.ptys[0].exit(1);
    await wait(() => s.row("SELECT status FROM sessions").status === "failed");
    expect((await post(s, sid, "restart"))?.status).toBe(200);
    expect(s.spawned[1].args).toContain("--session-id");
    expect(s.row("SELECT status FROM sessions WHERE id=?", sid).status).toBe("ended");
    expect(s.row("SELECT COUNT(*) n FROM sessions").n).toBe(2);
  });
});

describe("end session", () => {
  const live = async (s: ReturnType<typeof setup>, pr = true, n = 1) => {
    for (let i = 1; i <= n; i++) { s.ticket(`FRONTENDWO-${i}`); await s.sessions.approve(`FRONTENDWO-${i}`); }
    if (pr) s.db.prepare("UPDATE tickets SET pr=?, milestone='pr_open' WHERE ref='FRONTENDWO-1'").run('{"number":7}');
    return s.row("SELECT id FROM sessions WHERE ref='FRONTENDWO-1'").id as string;
  };
  const post = (s: ReturnType<typeof setup>, sid: string, a: string) => s.sessions.handle("POST", `/api/sessions/${sid}/${a}`);

  it("1: ends a live session with a PR, audited as owner", async () => {
    const s = setup(), sid = await live(s);
    expect((await post(s, sid, "end"))?.status).toBe(200);
    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    expect(s.ptys[0].killed).toBe(true);
    expect(s.row("SELECT status, ended_at FROM sessions").ended_at).toBeTruthy();
    expect(listAudit(s.db).some((a: any) => a.action === "session.end" && a.actor === "owner")).toBe(true);
  });
  it("2: refuses without a PR", async () => {
    const s = setup(), sid = await live(s, false);
    expect((await post(s, sid, "end"))?.status).toBe(409);
    expect(s.ptys[0].killed).toBe(false);
    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you");
  });
  it("3: refuses an ended row, 404 for unknown sid", async () => {
    const s = setup(), sid = await live(s);
    await post(s, sid, "end");
    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    expect((await post(s, sid, "end"))?.status).toBe(409);
    expect((await post(s, "nope", "end"))?.status).toBe(404);
  });
  it("4: frees the slot so a queued ticket starts", async () => {
    const s = setup(1), sid = await live(s);
    s.ticket("FRONTENDWO-2");
    expect((await s.sessions.approve("FRONTENDWO-2")).body).toEqual({ queuePosition: 1 });
    await post(s, sid, "end");
    await wait(() => s.spawned.length === 2);
    expect(s.spawned[1].args).toContain("FRONTENDWO-2");
  });
  it("5: resumes an ended row with --resume, milestone unchanged", async () => {
    const s = setup(), sid = await live(s);
    s.db.prepare("UPDATE sessions SET prompted=1").run();
    await post(s, sid, "end");
    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    expect((await post(s, sid, "resume"))?.status).toBe(200);
    expect(s.spawned[1].args.slice(0, 2)).toEqual(["--resume", sid]);
    expect(s.row("SELECT milestone m FROM tickets").m).toBe("pr_open");
  });
  it("6: resume is refused while the ticket has a running session", async () => {
    const s = setup(), sid = await live(s);
    s.db.prepare("UPDATE sessions SET prompted=1").run();
    await post(s, sid, "end");
    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    s.db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES ('r2','FRONTENDWO-1',2,'working','k','/x','z')").run();
    expect((await post(s, sid, "resume"))?.status).toBe(409);
  });
  it("7: Start over is refused on an ended row", async () => {
    const s = setup(), sid = await live(s);
    await post(s, sid, "end");
    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    expect((await post(s, sid, "restart"))?.status).toBe(409);
  });
  it("8: viewers cannot POST /end", () => {
    expect(viewerBlock("POST", "/api/sessions/x/end")).toBe(403);
  });

  describe("archived ticket in a Plane closed state", () => {
    // ticket goes live as open, then Sync archives it with the given Plane state
    const closed = async (s: ReturnType<typeof setup>, state: string) => {
      const sid = await live(s, false);
      s.db.prepare("UPDATE tickets SET state=?, archived=1 WHERE ref='FRONTENDWO-1'").run(state);
      return sid;
    };
    it("1: ends on Done with no PR, milestone unchanged, audited, slot freed", async () => {
      const s = setup(), sid = await closed(s, "Done");
      expect((await post(s, sid, "end"))?.status).toBe(200);
      await wait(() => s.row("SELECT status FROM sessions").status === "ended");
      expect(s.row("SELECT milestone m FROM tickets").m).toBe("planning");
      expect(listAudit(s.db).some((a: any) => a.action === "session.end" && a.actor === "owner")).toBe(true);
      s.ticket("FRONTENDWO-2");
      await s.sessions.approve("FRONTENDWO-2");
      expect(s.row("SELECT slot FROM sessions WHERE ref='FRONTENDWO-2'").slot).toBe(1);
    });
    it("2: ends on Cancelled with no PR", async () => {
      const s = setup(), sid = await closed(s, "Cancelled");
      expect((await post(s, sid, "end"))?.status).toBe(200);
      await wait(() => s.row("SELECT status FROM sessions").status === "ended");
    });
    it("3: refuses a skipped (open) archived ticket, pty stays alive", async () => {
      const s = setup(), sid = await closed(s, "In Progress");
      expect((await post(s, sid, "end"))?.status).toBe(409);
      expect(s.ptys[0].killed).toBe(false);
    });
    it("4: natural exit on a Done ticket with no PR ends, not fails", async () => {
      const s = setup();
      await closed(s, "Done");
      s.ptys[0].exit(1);
      await wait(() => s.row("SELECT status FROM sessions").status !== "waiting_on_you");
      expect(s.row("SELECT status FROM sessions").status).toBe("ended");
      expect(s.row("SELECT milestone m FROM tickets").m).not.toBe("failed");
    });
    it("5: resumes an ended row of the archived ticket with --resume", async () => {
      const s = setup(), sid = await closed(s, "Done");
      s.db.prepare("UPDATE sessions SET prompted=1").run();
      await post(s, sid, "end");
      await wait(() => s.row("SELECT status FROM sessions").status === "ended");
      expect((await post(s, sid, "resume"))?.status).toBe(200);
      expect(s.spawned[1].args.slice(0, 2)).toEqual(["--resume", sid]);
    });
    it("6: detail endable: live+PR / live+Done / live+open / ended", async () => {
      const api = (s: ReturnType<typeof setup>) => new Api(s.db, s.cfg, s.bus, {} as never, {} as never, {} as never, { giteaToken: false, claudeToken: false });
      const ok = (s: ReturnType<typeof setup>, sid: string) => (api(s).session(sid) as any).endable;
      let s = setup(), sid = await live(s);
      expect(ok(s, sid)).toBe(true);
      s = setup(); sid = await closed(s, "Done");
      expect(ok(s, sid)).toBe(true);
      s = setup(); sid = await closed(s, "In Progress");
      expect(ok(s, sid)).toBe(false);
      s = setup(); sid = await closed(s, "Done");
      await post(s, sid, "end");
      await wait(() => s.row("SELECT status FROM sessions").status === "ended");
      expect(ok(s, sid)).toBe(false);
    });
  });
});
