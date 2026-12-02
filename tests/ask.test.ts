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
import { isDrag, placeLauncher, stepLabel } from "../src/lib/ask-place.ts";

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
    await collect(ask.ask(args({ threadId: "s1" })));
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
  it("checks input and thread owners", async () => {
    const ask = make([delta("x\n"), { type: "result", subtype: "success" }]);
    expect(await status(ask.ask(args({ project: "nope" })))).toBe(400);
    expect(await status(ask.ask(args({ question: "  " })))).toBe(400);
    expect(await status(ask.ask(args({ question: "a".repeat(2001) })))).toBe(400);
    expect(await status(ask.ask(args({ threadId: "gone" })))).toBe(410);
    await collect(ask.ask(args()));
    expect(await status(ask.ask(args({ user: "u2", threadId: "s1" })))).toBe(403);
    expect(await collect(ask.ask(args({ threadId: "s1" })))).toContainEqual({ type: "done" });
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
      await askRoute(ask.ask({ user: "u1", ...(body as object), signal: ac.signal } as never), db, "Ann (u1)", (body as any).project, req, res, ac);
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
    const res = { writeHead: () => res, write: () => true, end: () => res } as never;
    const a = { user: "u1", project: label, question: "q" };
    await expect(askRoute(ask.ask(a), db, "Ann (u1)", label, { on: () => {} }, res, new AbortController())).rejects.toThrow();
    await expect(ask.ask(a).next()).resolves.toMatchObject({ value: { type: "thread" } });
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
