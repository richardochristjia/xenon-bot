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
  let proc: ChildProcess, base = "", cookie = "";
  beforeAll(async () => {
    const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
    base = `127.0.0.1:${port}`;
    const file = join(mkdtempSync(join(tmpdir(), "xenon-srv-")), "c.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), port, publicUrl: `http://${base}` }));
    // detached: kill the whole group, including the Next dev server
    proc = spawn("node_modules/.bin/tsx", ["server.ts"], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, XENON_CONFIG: file, XENON_FIXTURE: "1", NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1" } });
    await new Promise<void>((ok, fail) => {
      proc.stdout!.on("data", (d) => String(d).includes("listening") && ok());
      proc.on("exit", (c) => fail(new Error(`server exited ${c}`)));
    });
    const r = await fetch(`http://${base}/auth/login`, { method: "POST", headers: { origin: `http://${base}`, "content-type": "application/json" }, body: '{"token":"fixture"}' });
    cookie = r.headers.get("set-cookie")!.split(";")[0];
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
});
