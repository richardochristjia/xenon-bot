import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { EventBus, type XenonEvent } from "../src/server/events.ts";
import { Plane } from "../src/server/plane.ts";
import { Sync } from "../src/server/sync.ts";
import { Tickets } from "../src/server/tickets.ts";
import { sortQueue, waitingOnYou, type QueueItem } from "../src/lib/domain.ts";

const cfg = () => validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));

/** Stub `plane` binary: prints canned JSON from a data file, records argv. */
function stub(data: object) {
  const dir = mkdtempSync(join(tmpdir(), "plane-stub-"));
  const dataFile = join(dir, "data.json"), log = join(dir, "argv.log"), bin = join(dir, "plane");
  writeFileSync(dataFile, JSON.stringify(data));
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.join(" ") + "\\n");
const d = JSON.parse(fs.readFileSync(${JSON.stringify(dataFile)}, "utf8"));
if (d.error) { console.log(JSON.stringify({ error: d.error })); process.exit(1); }
console.log(JSON.stringify(d[a[1] + "." + a[2]] ?? {}));
`);
  chmodSync(bin, 0o755);
  return { bin, set: (d: object) => writeFileSync(dataFile, JSON.stringify(d)), argv: () => readFileSync(log, "utf8") };
}
const issue = (reference: string, over: object = {}) => ({
  id: reference, reference, title: reference, state: "Todo", priority: "none", url: "u", body_html: "", labels: ["klip-frontend"],
  assignees: [], updated_at: "2026-01-02T00:00:00Z", ...over });
const data = (issues: object[], labels = cfg().projects.map((p) => p.planeLabel), members: object[] = []) =>
  ({ "issues.list": { issues }, "labels.list": { labels: labels.map((name) => ({ name })) }, "projects.members": { members } });

function setup(d: object) {
  const s = stub(d), c = cfg(), db = openDb(":memory:"), bus = new EventBus(), events: XenonEvent[] = [];
  bus.on((e) => events.push(e));
  return { s, c, db, events, sync: new Sync(db, c, new Plane(c, s.bin), bus) };
}

describe("sort (AC1)", () => {
  const t = (ref: string, o: Partial<QueueItem>): QueueItem =>
    ({ ref, milestone: "new", priority: "none", updatedAt: "2026-01-01T00:00:00Z", ...o });
  it("orders waiting, running, then priority and newest update", () => {
    const items = [
      t("low-new", { priority: "low", updatedAt: "2026-01-09T00:00:00Z" }),
      t("urgent-old", { priority: "urgent", updatedAt: "2026-01-01T00:00:00Z" }),
      t("urgent-new", { priority: "urgent", updatedAt: "2026-01-05T00:00:00Z" }),
      t("running", { milestone: "planning", session: { status: "working" } }),
      t("ended", { milestone: "done", session: { status: "ended" }, priority: "high" }),
      t("gate-low", { milestone: "prompt_ready", priority: "low" }),
      t("gate-high-late", { milestone: "plan_ready", priority: "high", waitingSince: "2026-01-04T00:00:00Z" }),
      t("gate-high-early", { milestone: "needs_info", priority: "high", waitingSince: "2026-01-02T00:00:00Z" }),
      t("review", { milestone: "planning", session: { status: "working", reviewWaiting: true }, priority: "urgent" }),
    ];
    expect(sortQueue(items).map((x) => x.ref)).toEqual([
      "review", "gate-high-early", "gate-high-late", "gate-low", "running",
      "urgent-new", "urgent-old", "ended", "low-new"]);
  });
  it("waiting on you derivation", () => {
    expect(waitingOnYou(t("a", { session: { status: "waiting_on_you" } }))).toBe(true);
    expect(waitingOnYou(t("b", { milestone: "shipping", session: { status: "working" } }))).toBe(false);
  });
});

describe("sync (AC2, AC21, AC23)", () => {
  it("inserts as new with first_seen_at, archives Done/Cancelled, emits events, only reads", async () => {
    const { s, db, events, sync } = setup(data([issue("FRONTENDWO-1"), issue("FRONTENDWO-2", { state: "Done" })]));
    expect(await sync.sync()).toEqual({ ok: true });
    const rows = db.prepare("SELECT ref, milestone, archived, first_seen_at FROM tickets ORDER BY ref").all() as any[];
    expect(rows.map((r) => [r.ref, r.milestone, r.archived])).toEqual([["FRONTENDWO-1", "new", 0], ["FRONTENDWO-2", "new", 1]]);
    expect(rows[0].first_seen_at).toBeTruthy();
    expect(events.map((e) => e.type)).toEqual(["sync.progress", "sync.finished"]);
    expect(s.argv()).not.toMatch(/comment|state/); // no Plane write
    expect(s.argv()).toMatch(/--project FRONTENDWO --workspace it-payroll-2026/);
  });
  it("flags changed_since_draft without drafting; first_seen_at stays", async () => {
    const { s, db, sync } = setup(data([issue("FRONTENDWO-1")]));
    await sync.sync();
    const seen = (db.prepare("SELECT first_seen_at f FROM tickets").get() as any).f;
    db.prepare("INSERT INTO drafts (ref, kind, ticket_updated_at, created_at) VALUES ('FRONTENDWO-1','prompt','2026-01-02T00:00:00Z','x')").run();
    await sync.sync(); // same updated_at: not changed
    expect((db.prepare("SELECT changed_since_draft c FROM tickets").get() as any).c).toBe(0);
    s.set(data([issue("FRONTENDWO-1", { updated_at: "2026-01-03T00:00:00Z" })]));
    await sync.sync();
    const r = db.prepare("SELECT changed_since_draft c, first_seen_at f, milestone m FROM tickets").get() as any;
    expect([r.c, r.f, r.m]).toEqual([1, seen, "new"]);
    expect((db.prepare("SELECT COUNT(*) n FROM drafts").get() as any).n).toBe(1);
  });
  it("keeps a skipped ticket archived; a Done ticket reopened in Plane comes back", async () => {
    const { s, db, sync } = setup(data([issue("FRONTENDWO-1"), issue("FRONTENDWO-2", { state: "Done" })]));
    await sync.sync();
    await new Tickets(db, sync, {} as never, {} as never, {} as never).handle("POST", "/api/tickets/FRONTENDWO-1/skip", {});
    await sync.sync();
    const archived = () => (db.prepare("SELECT ref, archived FROM tickets ORDER BY ref").all() as any[]).map((r) => r.archived);
    expect(archived()).toEqual([1, 1]);
    s.set(data([issue("FRONTENDWO-1"), issue("FRONTENDWO-2")]));
    await sync.sync();
    expect(archived()).toEqual([1, 0]);
  });
  it("maps auth_error to kind auth", async () => {
    const { events, sync } = setup({ error: { code: "auth_error", message: "nope" } });
    expect(await sync.sync()).toEqual({ ok: false, kind: "auth" });
    expect(events.at(-1)).toMatchObject({ type: "sync.failed", kind: "auth" });
  });
  it("plane check reports missing labels and blocks on a foreign member", async () => {
    const c = cfg(), owner = c.allowedPlaneUserIds[0];
    const { s, sync } = setup(data([issue("FRONTENDWO-1")], ["klip-frontend"], [{ id: owner, display_name: "me" }]));
    await sync.sync();
    expect(sync.lastCheck()!.missingLabels).toEqual(c.projects.map((p) => p.planeLabel).filter((l) => l !== "klip-frontend"));
    expect(sync.draftBlockReason()).toBeNull();
    s.set(data([], undefined, [{ id: owner, display_name: "me" }, { id: "x", display_name: "Mallory" }]));
    await sync.sync();
    expect(sync.draftBlockReason()).toMatch(/Mallory/);
  });
  it("auto-sync is off by default", () => {
    const { c, sync } = setup(data([]));
    expect(c.autoSync.enabled).toBe(false);
    sync.startAutoSync();
    expect((sync as any).timer).toBeUndefined();
  });
  it("auto-sync on: syncs on its interval and never drafts (AC21)", async () => {
    const { c, sync, db } = setup(data([]));
    c.autoSync.enabled = true;
    c.autoSync.minutes = 0.0005; // 30 ms
    let runs = 0;
    const real = sync.sync.bind(sync);
    sync.sync = async () => (runs++, real());
    sync.startAutoSync();
    await new Promise((r) => setTimeout(r, 150));
    clearInterval((sync as any).timer);
    expect(runs).toBeGreaterThan(0);
    expect(db.prepare("SELECT count(*) c FROM drafts").get()).toEqual({ c: 0 });
  });
});
