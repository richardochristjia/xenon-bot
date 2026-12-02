import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/server/db.ts";
import { listAudit } from "../src/server/audit.ts";
import { validateConfig } from "../src/server/config.ts";
import { Ask, AskError, askRoute, askWorktree, insideRoot, LineMasker, maskSecrets, pathGuard } from "../src/server/ask.ts";
import { ensureWorktree, withRepoLock } from "../src/server/worktree.ts";
import { askThread, getThread, KEEP_PER_USER, listThreads, markGone, saveTurn, threadProject } from "../src/server/ask-threads.ts";
import { DatabaseSync } from "node:sqlite";
import { historyGroup, historyTime, isDrag, nearBottom, placeLauncher, stepLabel, stepLine, stepSummary } from "../src/lib/ask-place.ts";

describe("pathGuard", () => {
  const base = mkdtempSync(join(tmpdir(), "ask-"));
  const root = join(base, "wt"), out = join(base, "outside.txt");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(out, "x");
  writeFileSync(join(root, "src/a.ts"), "x");
  symlinkSync(out, join(root, "link"));
  const denied = async (tool_name: string, tool_input: object) =>
    !!(await pathGuard(root)({ tool_name, tool_input })).hookSpecificOutput;

  it("denies outside, .., symlink, and absolute or .. patterns", async () => {
    expect(await denied("Read", { file_path: out })).toBe(true);
    expect(await denied("Read", { file_path: "../outside.txt" })).toBe(true);
    expect(await denied("Read", { file_path: root + "-evil/x" })).toBe(true);
    expect(await denied("Read", { file_path: join(root, "link") })).toBe(true);
    expect(await denied("Glob", { pattern: "/etc/*" })).toBe(true);
    expect(await denied("Glob", { pattern: "../*" })).toBe(true);
    expect(await denied("Grep", { pattern: "x", glob: "../**" })).toBe(true);
  });
  it("allows inside, missing inside, and no path", async () => {
    expect(await denied("Read", { file_path: join(root, "src/a.ts") })).toBe(false);
    expect(insideRoot(root, "src/new/file.ts")).toBe(true);
    expect(await denied("Glob", { pattern: "**/*.ts" })).toBe(false);
    expect(await denied("Grep", { pattern: "x" })).toBe(false);
  });
});

describe("withRepoLock", () => {
  it("serializes per repo and survives a failure", async () => {
    const log: string[] = [];
    const slow = withRepoLock("r", async () => { log.push("a1"); await new Promise((r) => setTimeout(r, 30)); log.push("a2"); throw new Error("x"); });
    const next = withRepoLock("r", async () => { log.push("b"); });
    await expect(slow).rejects.toThrow();
    await next;
    expect(log).toEqual(["a1", "a2", "b"]);
  });
});

const SECRETS = [".env.development", "src/.env", "key.properties", "certs.pem", "src/client_secret.json", ".npmrc",
  "id_rsa", "src/id_ed25519.pub", ".netrc", "cert.pfx", "AuthKey_X.p8", "infra/terraform.tfstate", "terraform.tfstate.backup",
  "kubeconfig.yaml", "my-service-account.json", "src/app-firebase-adminsdk-x.json", ".htpasswd", "wp-config.php"];
const sh = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8" });
function fixtureRepo() {
  const base = mkdtempSync(join(tmpdir(), "ask-git-")), origin = join(base, "origin"), clone = join(base, "clone");
  mkdirSync(join(origin, "src"), { recursive: true });
  mkdirSync(join(origin, "infra"));
  for (const f of SECRETS) writeFileSync(join(origin, f), "s");
  writeFileSync(join(origin, "src/app.ts"), "ok");
  sh(base, "init", "-q", "-b", "main", origin);
  sh(origin, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  sh(origin, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "i");
  sh(base, "clone", "-q", origin, clone);
  const cfg = validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));
  cfg.worktreeRoot = join(base, "wts");
  const p = { ...cfg.projects[0], repoPath: clone, baseBranch: "main" };
  return { base, origin, clone, cfg, p };
}

describe("askWorktree", () => {
  it("leaves out secret-shaped files, keeps the clone full, and cleans an old worktree", async () => {
    const { cfg, p, clone } = fixtureRepo();
    const wt = await askWorktree(cfg, p);
    expect(existsSync(join(wt, "src/app.ts"))).toBe(true);
    for (const f of SECRETS)
      expect(existsSync(join(wt, f)), f).toBe(false);
    expect(existsSync(join(clone, "certs.pem"))).toBe(true);
    // an old worktree without sparse rules (full checkout) is cleaned on the next call
    sh(wt, "sparse-checkout", "disable");
    expect(existsSync(join(wt, "certs.pem"))).toBe(true);
    await askWorktree(cfg, p);
    expect(existsSync(join(wt, "certs.pem"))).toBe(false);
    expect(existsSync(join(wt, "src/app.ts"))).toBe(true);
  });
  it("serializes with a session ensure on the same repo", async () => {
    const { cfg, p } = fixtureRepo();
    const [a, b] = await Promise.all([askWorktree(cfg, p), ensureWorktree(cfg, p, "T-1")]);
    expect(existsSync(join(a, "src/app.ts"))).toBe(true);
    expect(existsSync(join(b, ".env.development"))).toBe(true);
  });
});

describe("maskSecrets / LineMasker", () => {
  it("masks token shapes", () => {
    expect(maskSecrets("k AKIAABCDEFGHIJKLMNOP x")).toBe("k [hidden] x");
    expect(maskSecrets("sk-abcdefghijklmnop1234")).toBe("[hidden]");
    expect(maskSecrets("t eyJhbGciOi.eyJzdWIiOi.abc_def")).toBe("t [hidden]");
    expect(maskSecrets(`password = "hunter2hunter2"`)).toBe(`password = "[hidden]"`);
    expect(maskSecrets("token: short")).toBe("token: short");
    expect(maskSecrets("Authorization: Bearer Zm9vYmFyYmF6cXV4MTIz")).toBe("Authorization: Bearer [hidden]");
    expect(maskSecrets(`a ghp_${"a1".repeat(18)} b gho_${"B".repeat(36)}`)).toBe("a [hidden] b [hidden]");
    expect(maskSecrets("glpat-abcdefghij0123456789 x")).toBe("[hidden] x");
    expect(maskSecrets("xoxb-1234567890-abcdefghij")).toBe("[hidden]");
    expect(maskSecrets("git clone https://bob:hunter2pass@example.com/r.git")).toBe("git clone https://bob:[hidden]@example.com/r.git");
  });
  it("hides a PEM block split across chunks", () => {
    const m = new LineMasker();
    const out = [m.push("before\n-----BEGIN RSA PRIV"), m.push("ATE KEY-----\nMIIEabc\nMIIEdef\n-----END RSA PRIVATE"), m.push(" KEY-----\nafter"), m.flush()].join("");
    expect(out).toBe("before\n[hidden]\nafter");
    expect(out).not.toMatch(/MIIE|BEGIN/);
  });
});

describe("Ask", () => {
  const cfg = validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));
  const label = cfg.projects[0].planeLabel;
  const delta = (text: string) => ({ type: "stream_event", session_id: "s1", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  const make = (msgs: unknown[] | (() => AsyncIterable<any>), calls: any[] = []) => {
    const q = (p: any) => { calls.push(p); return typeof msgs === "function" ? msgs() : (async function* () { yield* msgs; })(); };
    return new Ask(cfg, { cookieSecret: "x".repeat(20), claudeOauthToken: "tok" }, q, async () => "/wt");
  };
  const collect = async (g: AsyncGenerator<any>) => { const o: any[] = []; for await (const e of g) o.push(e); return o; };
  const args = (o: object = {}) => ({ user: "u1", project: label, question: "how?", ...o });
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const never = () => (async function* () { await gate; })();
  const status = async (g: AsyncGenerator<any>) => { try { await g.next(); } catch (e) { return (e as AskError).status; } };

  it("sets the same options on first and resumed calls, and streams masked text", async () => {
    const calls: any[] = [];
    const ask = make([delta("hello AKIAABCDEFGHIJKLMNOP\nrest"), { type: "assistant", session_id: "s1", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "/wt/src/a.ts" } }] } }, { type: "result", subtype: "success" }], calls);
    const ev = await collect(ask.ask(args()));
    expect(ev).toEqual([{ type: "thread", id: "s1" }, { type: "text", text: "hello [hidden]\n" }, { type: "tool", name: "Read", path: "src/a.ts" }, { type: "text", text: "rest" }, { type: "done" }]);
    await collect(ask.ask(args({ resume: "s1" })));
    for (const [i, c] of calls.entries()) {
      expect(c.options).toMatchObject({ tools: ["Read", "Grep", "Glob"], allowedTools: ["Read", "Grep", "Glob"], permissionMode: "dontAsk", settingSources: [], model: "sonnet", maxTurns: 30, cwd: "/wt" });
      expect(c.options.hooks.PreToolUse[0].hooks).toHaveLength(1);
      expect(c.options.env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(c.options.resume).toBe(i === 1 ? "s1" : undefined);
    }
  });
  it("reports a usage limit", async () => {
    const ev = await collect(make([{ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }, { type: "result", subtype: "error_during_execution" }]).ask(args()));
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "usage_limit", message: expect.stringMatching(/usage limit/) });
  });
  it("checks input", async () => {
    const ask = make([delta("x\n"), { type: "result", subtype: "success" }]);
    expect(await status(ask.ask(args({ project: "nope" })))).toBe(400);
    expect(await status(ask.ask(args({ question: "  " })))).toBe(400);
    expect(await status(ask.ask(args({ question: "a".repeat(2001) })))).toBe(400);
  });
  it("detects a missing conversation in the result text and in a thrown error", async () => {
    const gone = { type: "error", code: "thread_gone" };
    const fromResult = await collect(make([{ type: "result", subtype: "error_during_execution", errors: ["No conversation found with session ID: s9"] }]).ask(args({ resume: "s9" })));
    expect(fromResult.at(-1)).toMatchObject(gone);
    const thrown = make(() => (async function* () { throw new Error("No conversation found with session ID: s9"); })());
    expect((await collect(thrown.ask(args({ resume: "s9" })))).at(-1)).toMatchObject(gone);
    const other = await collect(make([{ type: "result", subtype: "error_during_execution" }]).ask(args()));
    expect(other.at(-1)).toMatchObject({ type: "error", code: "failed" });
  });
  it("caps 1 per user and 2 in total, and frees slots", async () => {
    const ask = make(never);
    const g1 = ask.ask(args()), g2 = ask.ask(args({ user: "u2" }));
    void g1.next(); void g2.next();
    await new Promise((r) => setTimeout(r, 10));
    expect(await status(ask.ask(args()))).toBe(429);
    expect(await status(ask.ask(args({ user: "u3" })))).toBe(429);
    release(); await g1.next(); await g2.next();
    expect(await status(ask.ask(args({ user: "u3" })))).not.toBe(429);
  });
  it("caps a second ask by the same user while the total has room", async () => {
    let free = () => {};
    const held = new Promise<void>((r) => { free = r; });
    const ask = make(() => (async function* () { await held; })());
    const g1 = ask.ask(args());
    void g1.next();
    await new Promise((r) => setTimeout(r, 10));
    setTimeout(free, 50); // so the mutation fails fast instead of hanging
    expect(await status(ask.ask(args()))).toBe(429);
    await g1.next();
  });
});

describe("askRoute", () => {
  const cfg = validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));
  const label = cfg.projects[0].planeLabel;
  const post = async (body: object) => {
    const db = openDb(":memory:");
    const q = () => (async function* () { yield { type: "stream_event", session_id: "s1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "hi\n" } } }; yield { type: "result", subtype: "success" }; })();
    const ask = new Ask(cfg, { cookieSecret: "x".repeat(20), claudeOauthToken: "tok" }, q as never, async () => "/wt");
    const srv = createServer(async (req, res) => {
      const ac = new AbortController();
      await askRoute(ask.ask({ user: "u1", ...(body as object), signal: ac.signal } as never), db, "Ann (u1)", (body as any).project, res, ac);
    });
    await new Promise<void>((r) => srv.listen(0, r));
    const r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/`, { method: "POST" });
    const text = await r.text();
    srv.close();
    return { status: r.status, text, rows: listAudit(db) as any[] };
  };
  it("audits actor and project, never the question, and streams NDJSON", async () => {
    const r = await post({ project: label, question: "SECRET-QUESTION" });
    expect(r.status).toBe(200);
    expect(r.text.trim().split("\n").map((l) => JSON.parse(l).type)).toEqual(["thread", "text", "done"]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ actor: "Ann (u1)", action: "ask", target: label });
    expect(JSON.stringify(r.rows)).not.toContain("SECRET-QUESTION");
  });
  it("answers 400 with no audit row for an unknown project", async () => {
    const r = await post({ project: "nope", question: "q" });
    expect(r.status).toBe(400);
    expect(r.rows).toHaveLength(0);
  });
  it("frees the cap slot when the audit throws", async () => {
    const db = openDb(":memory:");
    db.close();
    const q = () => (async function* () { yield { type: "stream_event", session_id: "s1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "hi\n" } } }; yield { type: "result", subtype: "success" }; })();
    const ask = new Ask(cfg, { cookieSecret: "x".repeat(20), claudeOauthToken: "tok" }, q as never, async () => "/wt");
    const res = { writeHead: () => res, write: () => true, end: () => res, on: () => res } as never;
    const a = { user: "u1", project: label, question: "q" };
    await expect(askRoute(ask.ask(a), db, "Ann (u1)", label, res, new AbortController())).rejects.toThrow();
    await expect(ask.ask(a).next()).resolves.toMatchObject({ value: { type: "thread" } });
  });
});

const DAY = 864e5;
const turn = (q: string) => ({ q, a: "ans", blocked: 0, steps: [{ name: "Read", path: "a.ts" }] });

describe("ask_threads migration", () => {
  it("adds the table to a version 6 file DB and bumps to 7", () => {
    const f = join(mkdtempSync(join(tmpdir(), "ask-db-")), "x.db");
    const fresh = openDb(f);
    fresh.exec("DROP TABLE ask_threads; PRAGMA user_version = 6");
    fresh.close();
    const db = openDb(f);
    expect((db.prepare("PRAGMA user_version").get() as any).user_version).toBe(7);
    expect(db.prepare("SELECT count(*) AS n FROM ask_threads").get()).toMatchObject({ n: 0 });
  });
});

describe("thread store", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  it("saves, appends, lists newest first without turns, and hides others", () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "a", owner: "u1", project: "P", session: "s1", turn: turn("first q"), now: now - 2000 });
    saveTurn(db, { id: "b", owner: "u1", project: "P", session: "s2", turn: turn("x".repeat(300)), now: now - 1000 });
    saveTurn(db, { id: "a", owner: "u1", project: "P", session: "s3", turn: turn("again"), now });
    expect(listThreads(db, "u1", now).map((t) => t.id)).toEqual(["a", "b"]);
    expect(listThreads(db, "u1", now)[0]).not.toHaveProperty("turns");
    expect(listThreads(db, "u2", now)).toEqual([]);
    expect(getThread(db, "u1", "a", now)).toMatchObject({ title: "first q", gone: false, session: "s3" });
    expect(getThread(db, "u1", "a", now)!.turns.map((t) => t.q)).toEqual(["first q", "again"]);
    expect(getThread(db, "u1", "b", now)!.title).toHaveLength(200);
    expect(getThread(db, "u2", "a", now)).toBeNull();
    expect(getThread(db, "u1", "zzz", now)).toBeNull();
    expect(getThread(db, "u1", "a", now + 31 * DAY)).toBeNull();
    markGone(db, "a");
    expect(getThread(db, "u1", "a", now)!.gone).toBe(true);
  });
  it("reads a row with corrupt turns as empty and still appends", () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "a", owner: "u1", project: "P", session: "s1", turn: turn("q"), now });
    db.prepare("UPDATE ask_threads SET turns = 'not json'").run();
    expect(getThread(db, "u1", "a", now)!.turns).toEqual([]);
    saveTurn(db, { id: "a", owner: "u1", project: "P", session: "s2", turn: turn("next"), now });
    expect(getThread(db, "u1", "a", now)!.turns.map((t) => t.q)).toEqual(["next"]);
  });
  it("prunes rows older than 30 days and beyond 50 per user", () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "old", owner: "u1", project: "P", session: "s", turn: turn("o"), now: now - 40 * DAY });
    for (let i = 0; i < KEEP_PER_USER + 3; i++) saveTurn(db, { id: `t${i}`, owner: "u1", project: "P", session: "s", turn: turn("q"), now: now + i });
    saveTurn(db, { id: "other", owner: "u2", project: "P", session: "s", turn: turn("q"), now });
    const ids = (db.prepare("SELECT id FROM ask_threads WHERE owner = 'u1'").all() as any[]).map((r) => r.id);
    expect(ids).toHaveLength(KEEP_PER_USER);
    expect(ids).not.toContain("old");
    expect(ids).not.toContain("t0");
    expect(db.prepare("SELECT id FROM ask_threads WHERE owner = 'u2'").all()).toHaveLength(1);
  });
});

describe("askThread", () => {
  const ok = (id = "s1", extra: any[] = []) => async function* (): AsyncGenerator<any> {
    yield { type: "thread", id }; yield { type: "text", text: "hi\n" }; yield { type: "tool", name: "Read", path: "a.ts" }; yield { type: "blocked" };
    yield* extra; yield { type: "done" };
  };
  const collect = async (g: AsyncGenerator<any>) => { const o: any[] = []; for await (const e of g) o.push(e); return o; };
  const code = async (g: AsyncGenerator<any>) => { try { await g.next(); } catch (e) { return (e as AskError).status; } };
  const rows = (db: DatabaseSync) => db.prepare("SELECT * FROM ask_threads").all() as any[];

  it("saves a finished answer, then appends a follow-up to the same thread", async () => {
    const db = openDb(":memory:");
    await collect(askThread(db, "u1", undefined, " why? ", ok(), "P"));
    expect(getThread(db, "u1", "s1")).toMatchObject({ project: "P", title: "why?", turns: [{ q: "why?", a: "hi\n", blocked: 1, steps: [{ name: "Read", path: "a.ts" }] }] });
    const seen: any[] = [];
    const ev = await collect(askThread(db, "u1", "s1", "more", (resume, project) => { seen.push([resume, project]); return ok("s2")(); }, "OTHER"));
    expect(seen).toEqual([["s1", "P"]]);
    expect(ev[0]).toEqual({ type: "thread", id: "s1" }); // the client's id stays stable
    const t = getThread(db, "u1", "s1")!;
    expect(t.turns).toHaveLength(2);
    expect(t.session).toBe("s2");
    expect(rows(db)).toHaveLength(1);
  });
  it("saves stopped: true when the consumer stops early", async () => {
    const db = openDb(":memory:");
    const g = askThread(db, "u1", undefined, "q", ok(), "P");
    await g.next(); await g.next();
    await g.return(undefined);
    expect(getThread(db, "u1", "s1")!.turns[0]).toMatchObject({ stopped: true, a: "hi\n" });
  });
  it("answers 404 and 410 and saves nothing", async () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "mine", owner: "u1", project: "P", session: "s", turn: turn("q") });
    expect(await code(askThread(db, "u2", "mine", "q", ok(), "P"))).toBe(404);
    expect(await code(askThread(db, "u1", "nope", "q", ok(), "P"))).toBe(404);
    markGone(db, "mine");
    expect(await code(askThread(db, "u1", "mine", "q", ok(), "P"))).toBe(410);
    expect(getThread(db, "u1", "mine")!.turns).toHaveLength(1);
  });
  it("passes a 429 before any event through and saves nothing, even on a follow-up", async () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "mine", owner: "u1", project: "P", session: "s", turn: turn("q") });
    const busy = async function* (): AsyncGenerator<any> { throw new AskError(429, "busy", "busy"); };
    expect(await code(askThread(db, "u1", "mine", "q", busy, "P"))).toBe(429);
    expect(await code(askThread(db, "u1", undefined, "q", busy, "P"))).toBe(429);
    expect(getThread(db, "u1", "mine")!.turns).toHaveLength(1);
    expect(rows(db)).toHaveLength(1);
  });
  it("saves nothing when a run fails after the thread event with no answer", async () => {
    const db = openDb(":memory:");
    const fail = async function* (): AsyncGenerator<any> { yield { type: "thread", id: "s2" }; yield { type: "error", code: "failed", message: "x" }; };
    await collect(askThread(db, "u1", undefined, "q", fail, "P"));
    expect(getThread(db, "u1", "s2")).toBeNull();
    expect(listThreads(db, "u1")).toEqual([]);
    expect(rows(db)).toEqual([]);
    saveTurn(db, { id: "mine", owner: "u1", project: "P", session: "s", turn: turn("q") });
    await collect(askThread(db, "u1", "mine", "q", fail, "P"));
    expect(getThread(db, "u1", "mine")).toMatchObject({ session: "s", turns: [{ q: "q" }] });
  });
  it("threadProject uses the saved thread's project over the one sent", () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "mine", owner: "u1", project: "A", session: "s", turn: turn("q") });
    expect(threadProject(db, "u1", "mine", "B")).toBe("A");
    expect(threadProject(db, "u2", "mine", "B")).toBe("B");
    expect(threadProject(db, "u1", "nope", "B")).toBe("B");
    expect(threadProject(db, "u1", undefined, "B")).toBe("B");
  });
  it("marks a thread gone on thread_gone and saves no turn", async () => {
    const db = openDb(":memory:");
    saveTurn(db, { id: "mine", owner: "u1", project: "P", session: "s", turn: turn("q") });
    const gone = async function* (): AsyncGenerator<any> { yield { type: "thread", id: "s" }; yield { type: "error", code: "thread_gone", message: "x" }; };
    const ev = await collect(askThread(db, "u1", "mine", "q", gone, "P"));
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "thread_gone", message: expect.stringMatching(/can't be continued/) });
    expect(getThread(db, "u1", "mine")).toMatchObject({ gone: true, turns: [{ q: "q" }] });
  });
});

describe("askRoute stop", () => {
  it("aborts the agent when the response closes", async () => {
    const db = openDb(":memory:");
    let onClose = () => {};
    const res = { writeHead: () => res, write: () => true, end: () => res, on: (_e: string, f: () => void) => { onClose = f; } } as never;
    const ac = new AbortController();
    const gen = (async function* () { yield { type: "thread", id: "s" } as const; })();
    await askRoute(gen, db, "a", "p", res, ac);
    expect(ac.signal.aborted).toBe(false);
    onClose();
    expect(ac.signal.aborted).toBe(true);
  });
});

describe("stepLabel", () => {
  it("shows a file name for Read and plain words for searches, never the raw pattern", () => {
    expect(stepLabel("Read", "src/features/authentication/session-management/hooks/useAuth.ts")).toBe("Reading useAuth.ts");
    expect(stepLabel("Grep", "(useAuthSession|refreshAccessTokenWithRetryAndBackoff)")).toBe("Searching the code…");
    expect(stepLabel("Glob", "**/*.tsx")).toBe("Looking for files…");
  });
});

describe("placeLauncher", () => {
  const vp = { w: 1000, h: 800 };
  it("snaps to the nearer side", () => {
    expect(placeLauncher({ x: 499, y: 400 }, vp).side).toBe("left");
    expect(placeLauncher({ x: 500, y: 400 }, vp).side).toBe("right");
  });
  it("clamps bottom 24px from both edges and re-clamps in a smaller viewport", () => {
    expect(placeLauncher({ x: 900, y: 790 }, vp).bottom).toBe(24);
    expect(placeLauncher({ x: 900, y: 10 }, vp).bottom).toBe(800 - 76 - 24);
    expect(placeLauncher({ x: 900, y: 400 }, vp).bottom).toBe(800 - 400 - 38);
    expect(placeLauncher({ x: 900, y: 10 }, { w: 1000, h: 300 }).bottom).toBe(300 - 76 - 24);
  });
  it("isDrag is false at 3px and true at 5px", () => {
    expect(isDrag(3, 0)).toBe(false);
    expect(isDrag(0, 5)).toBe(true);
  });
});

describe("stepSummary, stepLine, nearBottom", () => {
  it("summarises files and searches with singular and plural forms", () => {
    const r = { name: "Read" }, g = { name: "Grep" }, l = { name: "Glob" };
    expect(stepSummary([r, r, r, r, g, l])).toBe("Looked at 4 files · searched 2 times");
    expect(stepSummary([r, g])).toBe("Looked at 1 file · searched 1 time");
    expect(stepSummary([g, g, l])).toBe("Searched 3 times");
    expect(stepSummary([r])).toBe("Looked at 1 file");
    expect(stepSummary([])).toBe("");
  });
  it("names each step's verb", () => {
    expect(stepLine({ name: "Read", path: "a.ts" })).toEqual({ verb: "Read", what: "a.ts" });
    expect(stepLine({ name: "Grep", path: "foo" })).toEqual({ verb: "Searched for", what: "foo" });
    expect(stepLine({ name: "Glob", path: "*.ts" })).toEqual({ verb: "Looked for", what: "*.ts" });
  });
  it("nearBottom uses a 48px default", () => {
    expect(nearBottom({ scrollHeight: 1000, scrollTop: 452, clientHeight: 500 })).toBe(true);
    expect(nearBottom({ scrollHeight: 1000, scrollTop: 451, clientHeight: 500 })).toBe(false);
    expect(nearBottom({ scrollHeight: 1000, scrollTop: 400, clientHeight: 500 }, 100)).toBe(true);
  });
});

describe("historyGroup, historyTime", () => {
  const now = new Date(2026, 10, 20, 15, 0); // local Fri 20 Nov, 15:00
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
  it("groups by local day, then the last 7 days", () => {
    expect(historyGroup(at(20, 0, 5), now)).toBe("Today");
    expect(historyGroup(at(19, 23, 59), now)).toBe("This week");
    expect(historyGroup(at(14, 16), now)).toBe("This week");
    expect(historyGroup(at(13, 14), now)).toBe("Older");
  });
  it("formats today as minutes or hours", () => {
    expect(historyTime(at(20, 14, 59), now)).toBe("1 min ago");
    expect(historyTime(new Date(now.getTime() - 20e3).toISOString(), now)).toBe("just now");
    expect(historyTime(at(20, 14, 1), now)).toBe("59 min ago");
    expect(historyTime(at(20, 12), now)).toBe("3 h ago");
  });
  it("formats this week as a weekday and older as month and day", () => {
    expect(historyTime(at(17, 9), now)).toBe("Tue");
    expect(historyTime(at(3, 9), now)).toBe("Nov 3");
  });
});
