import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { EventBus, type XenonEvent } from "../src/server/events.ts";
import { Notifications } from "../src/server/notifications.ts";
import { Plane } from "../src/server/plane.ts";
import { Sync } from "../src/server/sync.ts";
import { Draft, type DraftResult } from "../src/server/draft.ts";
import { Tickets } from "../src/server/tickets.ts";
import { Writeback } from "../src/server/writeback.ts";

const cfg = () => validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));
const result = (o: Partial<DraftResult> = {}): DraftResult => ({ kind: "prompt", model: "sonnet", confidence: "high",
  openQuestions: [], filesLookedAt: ["a.ts"], prompt: "do FRONTENDWO-1", planeComment: "", ...o });

function setup(labels: string[], title = "Fix it", out: Partial<DraftResult> = {}) {
  const c = cfg(), db = openDb(":memory:"), bus = new EventBus(), calls: any[] = [], events: XenonEvent[] = [];
  const notes = new Notifications(db, bus);
  bus.on((e) => events.push(e));
  db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at,updated_at) VALUES ('FRONTENDWO-1',?,?,?,?)")
    .run(title, JSON.stringify(labels), "t", "2026-01-01T00:00:00Z");
  const messages: unknown[] = [{ type: "result", subtype: "success", structured_output: result(out) }];
  const queryFn = (p: any) => { calls.push(p); return (async function* () { yield* messages; })(); };
  const draft = new Draft(db, c, { cookieSecret: "x".repeat(20), claudeOauthToken: "tok" }, bus, queryFn, async () => "/wt");
  return { db, draft, calls, c, bus, events, messages, notes };
}
const row = (db: any) => db.prepare("SELECT * FROM drafts WHERE ref='FRONTENDWO-1'").get();
const milestone = (db: any) => db.prepare("SELECT milestone FROM tickets").get().milestone;
const assistantRateLimit = (text?: string) => ({ type: "assistant", error: "rate_limit", message: { content: text ? [{ type: "text", text }] : [] } });
const limitEvent = (status: "rejected" | "allowed_warning", resetsAt?: number) => ({ type: "rate_limit_event", rate_limit_info: { status, resetsAt } });
const noOutput = { type: "result", subtype: "success" };
const failureOf = (message: string) => ({ type: "draft.failed", ref: "FRONTENDWO-1", message });

describe("label rule (AC3)", () => {
  it("0 labels: needs_info, no SDK call", async () => {
    const { db, draft, calls, notes } = setup([]);
    await draft.draft("FRONTENDWO-1");
    expect(calls).toHaveLength(0);
    expect(row(db)).toMatchObject({ kind: "needs_info", block_kind: "no_label" });
    expect(row(db).plane_comment).toMatch(/^Add one of: NHCS_ESS_MSS/);
    expect(milestone(db)).toBe("needs_info");
    expect(notes.list()).toEqual([]);
  });
  it("2+ labels: split comment, no SDK call", async () => {
    const { db, draft, calls } = setup(["klip-frontend", "NHCS_Frontend"]);
    await draft.draft("FRONTENDWO-1");
    expect(calls).toHaveLength(0);
    expect(row(db)).toMatchObject({ block_kind: "multiple_labels" });
    expect(row(db).plane_comment).toMatch(/NHCS_Frontend and klip-frontend.*one ticket per repo/);
  });
  it("unregistered labels count as none", async () => {
    const { db, draft, calls } = setup(["random"]);
    await draft.draft("FRONTENDWO-1");
    expect(calls).toHaveLength(0);
    expect(row(db).block_kind).toBe("no_label");
  });
});

describe("draft agent", () => {
  it("saves a brief without a skill; schema and system prompt have none (AC1, AC2)", async () => {
    const { db, draft, calls } = setup(["klip-frontend"], "[Bug] broken");
    await draft.draft("FRONTENDWO-1");
    expect(row(db).skill).toBeNull();
    expect(milestone(db)).toBe("prompt_ready");
    const o = calls[0].options;
    expect(o.outputFormat.schema.properties).not.toHaveProperty("skill");
    expect(o.outputFormat.schema.required).not.toContain("skill");
    expect(o.systemPrompt).toMatch(/plain text of about 150 words/);
    expect(o.systemPrompt).toMatch(/Do not name any skill or slash command/);
    expect(o.systemPrompt).not.toMatch(/diagnose-bug|\/forge/);
  });
  it("empty prompt becomes needs_info without an error notification", async () => {
    const { db, draft, notes } = setup(["klip-frontend"], "x", { prompt: "  " });
    await draft.draft("FRONTENDWO-1");
    expect(milestone(db)).toBe("needs_info");
    expect(notes.list()).toEqual([]);
  });
  it("read-only tools, worktree cwd, env without ANTHROPIC_API_KEY (AC5)", async () => {
    process.env.ANTHROPIC_API_KEY = "secret"; process.env.XENON_TEST_SECRET = "s";
    try {
      const { draft, calls } = setup(["klip-frontend"]);
      await draft.draft("FRONTENDWO-1");
      const o = calls[0].options;
      expect(o.allowedTools).toEqual(["Read", "Grep", "Glob"]);
      expect(o.tools).toEqual(["Read", "Grep", "Glob"]);
      expect(o.cwd).toBe("/wt");
      expect(o.env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(o.env.XENON_TEST_SECRET).toBeUndefined();
      expect(o.env.CLAUDE_CODE_OAUTH_TOKEN).toBe("tok");
      expect(o.outputFormat.type).toBe("json_schema");
      expect(calls[0].prompt).toMatch(/FRONTENDWO-1/);
    } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.XENON_TEST_SECRET; }
  });
  it("redraft clears changed_since_draft; SDK failure returns ticket to new", async () => {
    const { db, draft } = setup(["klip-frontend"]);
    db.prepare("UPDATE tickets SET changed_since_draft=1").run();
    await draft.draft("FRONTENDWO-1");
    expect(db.prepare("SELECT changed_since_draft c FROM tickets").get()).toEqual({ c: 0 });
    const bad = new Draft(db, cfg(), { cookieSecret: "x" }, new EventBus(), () => (async function* () { yield { type: "result", subtype: "error_max_turns" }; })(), async () => "/wt");
    await expect(bad.draft("FRONTENDWO-1")).rejects.toThrow(/error_max_turns/);
    expect(milestone(db)).toBe("new");
  });
});

describe("draft failure notifications", () => {
  it("uses the assistant rate-limit reset despite a success result without output, and permits retry", async () => {
    const { db, draft, events, messages, notes } = setup(["klip-frontend"]);
    const [success] = messages;
    messages.splice(0, 1, assistantRateLimit("You've hit your 5-hour limit · resets 9:30pm (Asia/Jakarta)"), noOutput);
    const message = "Claude usage limit reached. Try again after 9:30pm (Asia/Jakarta).";

    await expect(draft.draft("FRONTENDWO-1")).rejects.toThrow(message);
    expect(row(db)).toBeUndefined();
    expect(milestone(db)).toBe("new");
    expect(events.filter((e) => e.type === "draft.failed")).toEqual([failureOf(message)]);
    expect(events.some((e) => e.type === "draft.ready")).toBe(false);
    const [note] = notes.list();
    expect(notes.list()).toEqual([expect.objectContaining({ kind: "error", ref: "FRONTENDWO-1", message: `FRONTENDWO-1 ${message}`, read: false })]);
    expect(events.filter((e) => e.type === "notification.created")).toEqual([{ type: "notification.created", notification: note }]);

    messages.splice(0, messages.length, success);
    await draft.draft("FRONTENDWO-1");
    expect(milestone(db)).toBe("prompt_ready");
    expect(row(db)).toMatchObject({ kind: "prompt" });
    expect(notes.list()).toEqual([note]);
  });

  it("prefers the rejected SDK rate-limit event's reset timestamp", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-01-01T12:00:00Z"));
    try {
      const { draft, messages, events } = setup(["klip-frontend"]);
      const reset = Date.parse("2026-01-01T13:30:00Z") / 1000;
      messages.splice(0, 1, limitEvent("rejected", reset), assistantRateLimit("You've hit your 5-hour limit · resets 9:30pm (Asia/Jakarta)"), noOutput);
      await expect(draft.draft("FRONTENDWO-1")).rejects.toThrow("Claude usage limit reached.");
      expect(events.filter((e) => e.type === "draft.failed")).toEqual([failureOf("Claude usage limit reached. Try again after Jan 1, 1:30 PM UTC.")]);
    } finally { clock.mockRestore(); }
  });

  it.each([
    ["missing assistant reset", assistantRateLimit()],
    ["invalid assistant time", assistantRateLimit("You've hit your 5-hour limit · resets 19:99pm (Asia/Jakarta)")],
    ["invalid assistant zone", assistantRateLimit("You've hit your 5-hour limit · resets 9:30pm (private/worktree)")],
    ["unexpected assistant suffix", assistantRateLimit("You've hit your 5-hour limit · resets 9:30pm (Asia/Jakarta) /private/worktree")],
    ["missing event reset", limitEvent("rejected")],
    ["invalid event reset", limitEvent("rejected", Number.MAX_SAFE_INTEGER)],
  ])("does not show %s", async (_name, signal) => {
    const { draft, messages, events } = setup(["klip-frontend"]);
    messages.splice(0, 1, signal, noOutput);
    await expect(draft.draft("FRONTENDWO-1")).rejects.toThrow("Claude usage limit reached. Try again later.");
    expect(events.filter((e) => e.type === "draft.failed")).toEqual([failureOf("Claude usage limit reached. Try again later.")]);
  });

  it("does not fail a valid structured result after a nonblocking usage warning", async () => {
    const { db, draft, messages, notes } = setup(["klip-frontend"]);
    messages.unshift(limitEvent("allowed_warning", Math.floor(Date.now() / 1000) + 3600));
    await draft.draft("FRONTENDWO-1");
    expect(milestone(db)).toBe("prompt_ready");
    expect(notes.list()).toEqual([]);
  });

  it("gives safe retry copy for an SDK failure after a nonblocking warning", async () => {
    const { draft, messages, events } = setup(["klip-frontend"]);
    messages.splice(0, 1, limitEvent("allowed_warning"), { type: "result", subtype: "error_during_execution", errors: ["provider diagnostics"] });
    await expect(draft.draft("FRONTENDWO-1")).rejects.toThrow("error_during_execution");
    expect(events.filter((e) => e.type === "draft.failed")).toEqual([failureOf("Couldn't draft this ticket. Try Draft prompt again.")]);
  });

  it("does not expose worktree or Git diagnostics", async () => {
    const { db, c, bus, events } = setup(["klip-frontend"]);
    const draft = new Draft(db, c, { cookieSecret: "x" }, bus, undefined, async () => { throw new Error("fatal: git worktree /private/repo"); });
    await expect(draft.draft("FRONTENDWO-1")).rejects.toThrow("fatal: git worktree /private/repo");
    expect(events.filter((e) => e.type === "draft.failed")).toEqual([failureOf("Couldn't draft this ticket. Try Draft prompt again.")]);
  });
});

/** Stub plane binary that fails the first `failures` writes. */
function stubPlane(failures: number) {
  const dir = mkdtempSync(join(tmpdir(), "plane-wb-")), bin = join(dir, "plane"), log = join(dir, "argv.log"), n = join(dir, "n");
  writeFileSync(n, "0");
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.join(" ") + "\\n");
const i = Number(fs.readFileSync(${JSON.stringify(n)}, "utf8")); fs.writeFileSync(${JSON.stringify(n)}, String(i + 1));
if (i < ${failures}) { console.log(JSON.stringify({ error: { code: "http", message: "502" } })); process.exit(1); }
console.log("{}");
`);
  chmodSync(bin, 0o755);
  return { bin, argv: () => readFileSync(log, "utf8").trim().split("\n") };
}

describe("writeback (AC15) and no write before Gate 1 (AC7)", () => {
  it("retries once after a failure, logging both rows", async () => {
    const s = stubPlane(1), c = cfg(), db = openDb(":memory:"), bus = new EventBus();
    const wb = new Writeback(db, new Plane(c, s.bin), bus, 1);
    const id = await wb.write("FRONTENDWO-1", "state", { state: "In Progress" });
    const rows = db.prepare("SELECT ok, error FROM writebacks ORDER BY id").all();
    expect(rows).toEqual([{ ok: 0, error: "502" }, { ok: 1, error: null }]);
    expect(id).toBe(2);
    expect(db.prepare("SELECT action, ok FROM audit ORDER BY id").all()).toEqual([{ action: "plane.state", ok: 0 }, { action: "plane.state", ok: 1 }]); // AC20
    expect(db.prepare("SELECT count(*) c FROM notifications").get()).toEqual({ c: 0 });
    expect(s.argv()[0]).toMatch(/issues state FRONTENDWO-1 --state In Progress/);
  });
  it("notifies after the retry fails, then manual retry succeeds", async () => {
    const s = stubPlane(2), c = cfg(), db = openDb(":memory:");
    const wb = new Writeback(db, new Plane(c, s.bin), new EventBus(), 1);
    await wb.write("FRONTENDWO-1", "comment", { text: "hi" });
    expect(db.prepare("SELECT count(*) c FROM writebacks WHERE ok=0").get()).toEqual({ c: 2 });
    expect(db.prepare("SELECT kind FROM notifications").all()).toEqual([{ kind: "writeback_failed" }]);
    expect(s.argv()[0]).toMatch(/issues comment FRONTENDWO-1 --body-file .*body\.md/);
    const next = await wb.retry(2);
    expect(db.prepare("SELECT ok FROM writebacks WHERE id = ?").get(next)).toEqual({ ok: 1 });
    expect(await wb.retry(999)).toBeNull();
  });
  it("draft routes write nothing to Plane and return 409 while blocked", async () => {
    const s = stubPlane(0), c = cfg(), db = openDb(":memory:"), bus = new EventBus();
    const plane = new Plane(c, s.bin), sync = new Sync(db, c, plane, bus);
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('FRONTENDWO-1','t','[]','t')").run();
    const draft = new Draft(db, c, { cookieSecret: "x" }, bus, () => (async function* () {})(), async () => "/wt");
    const api = new Tickets(db, sync, draft, new Writeback(db, plane, bus, 1), null as never, bus);
    expect((await api.handle("POST", "/api/tickets/FRONTENDWO-1/draft", {}))?.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(db.prepare("SELECT milestone m FROM tickets").get()).toEqual({ m: "needs_info" });
    sync.planeCheck([], [{ id: "x", display_name: "Stranger" }]);
    const r = await api.handle("POST", "/api/tickets/FRONTENDWO-1/redraft", {});
    expect(r?.status).toBe(409);
    expect(JSON.stringify(r?.body)).toMatch(/Stranger/);
    expect(await api.handle("GET", "/api/tickets/NOPE", {})).toMatchObject({ status: 404 });
    expect(() => s.argv()).toThrow(); // plane never invoked
  });
});
