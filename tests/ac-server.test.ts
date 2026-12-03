import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

it("AC19: non-loopback bind without an owner exits non-zero naming the missing config", () => {
  const cfg = { ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), host: "0.0.0.0", owner: {} };
  const file = join(mkdtempSync(join(tmpdir(), "xenon-bind-")), "c.json");
  writeFileSync(file, JSON.stringify(cfg));
  const r = spawnSync("npx", ["tsx", "server.ts"], { encoding: "utf8", env: { ...process.env, XENON_CONFIG: file, XENON_FIXTURE: "" }, timeout: 25000 });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/no login configured \(owner\.planeUserId\)/);
});

describe("real server in fixture mode", () => {
  let proc: ChildProcess, base = "", cookie = "", viewer = "";
  beforeAll(async () => {
    const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
    base = `127.0.0.1:${port}`;
    const file = join(mkdtempSync(join(tmpdir(), "xenon-srv-")), "c.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), port, publicUrl: `http://${base}` }));
    // detached: kill the whole group, including the Next dev server
    proc = spawn("node_modules/.bin/tsx", ["server.ts"], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, XENON_CONFIG: file, XENON_FIXTURE: "1", XENON_NEXT_DIR: ".next-test", NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1" } });
    await new Promise<void>((ok, fail) => {
      proc.stdout!.on("data", (d) => String(d).includes("listening") && ok());
      proc.on("exit", (c) => fail(new Error(`server exited ${c}`)));
    });
    const r = await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: '{"token":"fixture"}' });
    cookie = r.headers.get("set-cookie")!.split(";")[0];
    const v = await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: '{"token":"fixture-viewer"}' });
    viewer = v.headers.get("set-cookie")!.split(";")[0];
  }, 90_000);
  afterAll(() => { try { process.kill(-proc.pid!); } catch { /* already gone */ } });

  const upgrade = (path: string, headers: Record<string, string> = {}) => new Promise<number | "open">((res) => {
    const w = new WebSocket(`ws://${base}${path}`, { headers });
    w.on("open", () => { w.close(); res("open"); });
    w.on("unexpected-response", (_q, r) => res(r.statusCode!));
    w.on("error", () => {});
  });

  it("WebSockets need the session cookie (AC17)", async () => {
    expect(cookie).toMatch(/^xenon_session=/);
    expect(await upgrade("/ws/events")).toBe(401);
    expect(await upgrade("/ws/terminal/x")).toBe(401);
    expect(await upgrade("/ws/events", { cookie })).toBe("open");
  });

  it("refuses a foreign Origin on WebSockets and mutating requests", async () => {
    const evil = "https://evil.example";
    expect(await upgrade("/ws/events", { cookie, origin: evil })).toBe(403);
    expect(await upgrade("/ws/terminal/x", { cookie, origin: evil })).toBe(403);
    expect(await upgrade("/ws/events", { cookie, origin: `http://${base}` })).toBe("open");
    expect((await fetch(`http://${base}/api/sync`, { method: "POST", headers: { cookie, origin: evil } })).status).toBe(403);
    expect((await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: evil }, body: '{"token":"fixture"}' })).status).toBe(403);
    expect((await fetch(`http://${base}/api/state`, { headers: { cookie, origin: evil } })).status).toBe(200);
  });

  it("viewers get 403 on changes, 200 on logout, and cannot reach owner-only routes (AC3, AC4)", async () => {
    const call = (path: string, method: string, c = viewer) => fetch(`http://${base}${path}`, { method, headers: { cookie: c, origin: `http://${base}` }, redirect: "manual" });
    expect((await (await call("/api/state", "GET")).json()).role).toBe("viewer");
    expect((await (await call("/api/state", "GET", cookie)).json()).role).toBe("owner");
    for (const [m, p] of [["POST", "/api/sync"], ["POST", "/api/tickets/X-1/draft"], ["PUT", "/api/tickets/X-1/prompt"], ["PUT", "/api/settings"], ["POST", "/api/checks"]]) expect((await call(p, m)).status).toBe(403);
    for (const p of ["/api/settings", "/api/audit"]) expect((await call(p, "GET")).status).toBe(403);
    const page = await call("/settings", "GET");
    expect([page.status, page.headers.get("location")]).toEqual([302, "/"]);
    expect((await call("/api/audit", "GET", cookie)).status).toBe(200);
    expect((await call("/auth/logout", "POST")).status).toBe(200);
  });

  it("POST /api/ask: viewer ok, signed-out 401, foreign origin 403", async () => {
    const post = (headers: Record<string, string>) => fetch(`http://${base}/api/ask`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ project: "x", question: "q" }) }).then(async (r) => { await r.text(); return r.status; });
    const login = await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: '{"token":"fixture-viewer"}' });
    const v = login.headers.get("set-cookie")!.split(";")[0]; // fresh: an earlier test logs the shared viewer out
    expect(await post({ cookie: v, origin: `http://${base}` })).toBe(200);
    expect(await post({ origin: `http://${base}` })).toBe(401);
    expect(await post({ cookie: v, origin: "http://evil.example" })).toBe(403);
  });
  it("thread routes: owner sees the thread without its session, others get 404", async () => {
    const login = async (token: string) => (await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: JSON.stringify({ token }) })).headers.get("set-cookie")!.split(";")[0];
    const owner = await login("fixture"), v = await login("fixture-viewer");
    const body = await (await fetch(`http://${base}/api/ask`, { method: "POST", headers: { cookie: owner, origin: `http://${base}`, "content-type": "application/json" }, body: JSON.stringify({ project: "x", question: "where is login?" }) })).text();
    const id = body.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "thread").id;
    const get = (path: string, c = owner) => fetch(`http://${base}${path}`, { headers: { cookie: c } });
    const list = await (await get("/api/ask/threads")).json();
    expect(list.threads.map((t: any) => t.id)).toContain(id);
    for (const t of list.threads) expect(t).not.toHaveProperty("session");
    const one = await get(`/api/ask/threads/${id}`);
    expect(one.status).toBe(200);
    const t = await one.json();
    expect(t.turns).toHaveLength(1);
    expect(t).not.toHaveProperty("session");
    expect((await get(`/api/ask/threads/${id}`, v)).status).toBe(404);
    expect((await get("/api/ask/threads/nope")).status).toBe(404);
  });
  it("a viewer terminal is read-only (AC5)", async () => {
    // the previous test logged the first viewer cookie out
    const v = await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: '{"token":"fixture-viewer"}' });
    const ws = new WebSocket(`ws://${base}/ws/terminal/x`, { headers: { cookie: v.headers.get("set-cookie")!.split(";")[0] } });
    const got: string[] = [];
    ws.on("message", (m) => got.push(String(m)));
    await new Promise((r) => ws.on("open", r));
    await new Promise((r) => setTimeout(r, 300));
    ws.send("zzkey");
    await new Promise((r) => setTimeout(r, 300));
    ws.close();
    expect(got.length).toBeGreaterThan(0);
    expect(got.join("")).not.toContain("zzkey");
  });
});
