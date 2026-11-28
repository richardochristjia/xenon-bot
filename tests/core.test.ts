import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindGuard, validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { Auth, clientIp } from "../src/server/auth.ts";
import { audit, listAudit } from "../src/server/audit.ts";
import { EventBus } from "../src/server/events.ts";
import { Fixture, fixtureApi, SCENARIOS } from "../src/server/fixture.ts";

const raw = () => JSON.parse(readFileSync("xenon.config.example.json", "utf8"));

describe("config", () => {
  it("accepts the example", () => expect(validateConfig(raw()).port).toBe(4600));
  it("names the bad key", () => {
    const r = raw(); delete r.plane.host;
    expect(() => validateConfig(r)).toThrow(/"plane\.host"/);
    const p = raw(); p.projects[1].color = 5;
    expect(() => validateConfig(p)).toThrow(/"projects\[1\]\.color"/);
  });
  it("bind guard (AC19)", () => {
    const c = validateConfig(raw());
    expect(bindGuard(c)).toBeNull();
    c.host = "0.0.0.0"; c.owner.planeUserId = "";
    expect(bindGuard(c)).toMatch(/owner\.planeUserId/);
  });
});

describe("db + audit", () => {
  it("migrates all tables", () => {
    const db = openDb(":memory:");
    const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r: any) => r.name);
    for (const n of ["tickets", "drafts", "sessions", "writebacks", "notifications", "audit", "auth_sessions", "settings"])
      expect(t).toContain(n);
    audit(db, "me", "login", "x");
    expect(listAudit(db)).toHaveLength(1);
  });
});

describe("auth", () => {
  const OWNER = "owner-id";
  let plane: ReturnType<typeof createServer>, host = "", calls = 0;
  beforeAll(async () => {
    plane = createServer((req, res) => {
      calls++;
      const k = req.headers["x-api-key"];
      if (k === "owner" || k === "other") res.end(JSON.stringify({ id: k === "owner" ? OWNER : "x", display_name: "Rich" }));
      else res.writeHead(401).end();
    });
    await new Promise<void>((r) => plane.listen(0, "127.0.0.1", r));
    host = `http://127.0.0.1:${(plane.address() as any).port}`;
  });
  afterAll(() => plane.close());

  const make = () => {
    const cfg = validateConfig(raw());
    cfg.plane.host = host; cfg.owner.planeUserId = OWNER; cfg.publicUrl = "https://xenon.example";
    const db = openDb(":memory:");
    return { db, auth: new Auth(db, cfg, "s".repeat(32)) };
  };

  it("owner gets a 7-day HttpOnly Secure cookie; token not stored (AC18)", async () => {
    const { db, auth } = make();
    const r = await auth.login("1.1.1.1", "owner");
    expect(r.status).toBe(200);
    expect((listAudit(db) as any[]).some((a) => a.action === "login" && a.ok === 1)).toBe(true); // AC20
    expect(r.cookie).toMatch(/HttpOnly; Secure; SameSite=Lax; Max-Age=604800/);
    const id = /xenon_session=([^;]+)/.exec(r.cookie!)![1];
    expect(auth.session({ headers: { cookie: `xenon_session=${id}` } } as any)).toEqual({ displayName: "Rich" });
    const dump = JSON.stringify(db.prepare("SELECT * FROM auth_sessions").all()) + JSON.stringify(listAudit(db));
    expect(dump).not.toContain("\"owner\"");
    expect(dump).not.toContain(id);
  });
  it("refuses other users and bad tokens", async () => {
    const { auth } = make();
    expect((await auth.login("2.2.2.2", "other")).status).toBe(403);
    expect((await auth.login("2.2.2.2", "nope")).status).toBe(401);
  });
  it("6th failure in 60s is refused without calling Plane", async () => {
    const { auth } = make();
    for (let i = 0; i < 5; i++) await auth.login("3.3.3.3", "nope");
    const before = calls;
    expect((await auth.login("3.3.3.3", "owner")).status).toBe(429);
    expect(calls).toBe(before);
  });
  it("rate-limit key is X-Real-IP only from the loopback proxy (AC18)", () => {
    const req = (peer: string, real?: string) => ({ socket: { remoteAddress: peer }, headers: real ? { "x-real-ip": real } : {} }) as any;
    expect(clientIp(req("127.0.0.1", "1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(req("::ffff:127.0.0.1", "1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(req("127.0.0.1"))).toBe("127.0.0.1");
    expect(clientIp(req("5.6.7.8", "1.2.3.4"))).toBe("5.6.7.8");
  });
  it("gate: 401 for api, redirect for pages, open for login and hooks (AC17)", () => {
    const { auth } = make();
    const run = (path: string) => {
      let status = 0;
      const res: any = { writeHead: (s: number) => ((status = s), { end() {} }) };
      const ok = auth.gate({ headers: {} } as any, res, path);
      return { ok, status };
    };
    expect(run("/api/state")).toEqual({ ok: false, status: 401 });
    expect(run("/")).toEqual({ ok: false, status: 302 });
    expect(run("/queue")).toEqual({ ok: false, status: 302 });
    for (const p of ["/login", "/auth/login", "/internal/hooks/abc", "/icon.svg"]) expect(run(p).ok).toBe(true);
    for (const p of ["/icon.svg.map", "/settings", "/sessions"]) expect(run(p)).toEqual({ ok: false, status: 302 });
  });
});

describe("events + fixture", () => {
  it("throttles session.preview to 4/s per session", () => {
    const bus = new EventBus(); const got: unknown[] = [];
    bus.on((e) => got.push(e));
    for (let i = 0; i < 10; i++) bus.emit({ type: "session.preview", id: "a", line: String(i) });
    bus.emit({ type: "session.preview", id: "b", line: "x" });
    expect(got).toHaveLength(2);
  });
  it("fixture reaches all declared scenarios (AC24)", () => {
    const f = new Fixture();
    for (const s of SCENARIOS) { expect(f.set(s)).toBe(true); expect(f.state().scenario).toBe(s); }
    expect(f.set("not-a-scenario")).toBe(false);
    expect(new Set(SCENARIOS.map((s) => JSON.stringify((f.set(s), f.state())))).size).toBe(SCENARIOS.length);
  });
  it("fixture serves ticket and session detail", () => {
    const f = new Fixture(); f.set("S10");
    expect(fixtureApi(f, "GET", "/api/tickets/FRONTENDWO-12")?.status).toBe(200);
    expect(fixtureApi(f, "GET", "/api/sessions/s-17")?.status).toBe(200);
    expect(fixtureApi(f, "GET", "/api/tickets/NOPE-1")?.status).toBe(404);
    expect(fixtureApi(f, "GET", "/api/state")).toBeNull();
  });
});
