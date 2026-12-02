import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindGuard, validateConfig } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";
import { Auth, clientIp, viewerBlock } from "../src/server/auth.ts";
import { audit, listAudit } from "../src/server/audit.ts";
import { EventBus } from "../src/server/events.ts";
import { Api } from "../src/server/api.ts";
import { Notifications } from "../src/server/notifications.ts";
import { Fixture, fixtureApi, SCENARIOS } from "../src/server/fixture.ts";
import type { GEvent } from "../src/lib/graph-layout.ts";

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
      if (k === "owner" || k === "other" || k === "member") res.end(JSON.stringify({ id: k === "owner" ? OWNER : k === "member" ? "m1" : "x", display_name: "Rich" }));
      else res.writeHead(401).end();
    });
    await new Promise<void>((r) => plane.listen(0, "127.0.0.1", r));
    host = `http://127.0.0.1:${(plane.address() as any).port}`;
  });
  afterAll(() => plane.close());

  let members: string[] = [];
  const make = () => {
    members = [];
    const cfg = validateConfig(raw());
    cfg.plane.host = host; cfg.owner.planeUserId = OWNER; cfg.publicUrl = "https://xenon.example";
    const db = openDb(":memory:");
    return { db, auth: new Auth(db, cfg, "s".repeat(32), () => members) };
  };

  it("owner gets a 7-day HttpOnly Secure cookie; token not stored (AC18)", async () => {
    const { db, auth } = make();
    const r = await auth.login("1.1.1.1", "owner");
    expect(r.status).toBe(200);
    expect((listAudit(db) as any[]).some((a) => a.action === "login" && a.ok === 1)).toBe(true); // AC20
    expect(r.cookie).toMatch(/HttpOnly; Secure; SameSite=Lax; Max-Age=604800/);
    const id = /xenon_session=([^;]+)/.exec(r.cookie!)![1];
    expect(auth.session({ headers: { cookie: `xenon_session=${id}` } } as any)).toEqual({ displayName: "Rich", userId: OWNER, role: "owner" });
    const dump = JSON.stringify(db.prepare("SELECT * FROM auth_sessions").all()) + JSON.stringify(listAudit(db));
    expect(dump).not.toContain("\"owner\"");
    expect(dump).not.toContain(id);
  });
  it("refuses other users and bad tokens", async () => {
    const { auth } = make();
    expect((await auth.login("2.2.2.2", "other")).status).toBe(403);
    expect((await auth.login("2.2.2.2", "nope")).status).toBe(401);
  });
  const cookieOf = (r: { cookie?: string }) => ({ headers: { cookie: `xenon_session=${/xenon_session=([^;]+)/.exec(r.cookie!)![1]}` } }) as any;
  const gateStatus = (auth: Auth, req: any, path: string) => {
    let status = 0, head: any, body = "";
    auth.gate(req, { writeHead: (s: number, h: any) => ((status = s), (head = h), { end: (b = "") => (body = b) }) } as any, path);
    return { status, head, body };
  };
  it("a Frontend Work member signs in as viewer; an unknown user is refused; the owner wins over membership", async () => {
    const { auth } = make();
    members = ["m1", OWNER];
    const v = await auth.login("4.4.4.4", "member");
    expect(v.status).toBe(200);
    expect(v.body).toEqual({ displayName: "Rich", role: "viewer" });
    expect(auth.session(cookieOf(v))).toMatchObject({ userId: "m1", role: "viewer" });
    expect((await auth.login("4.4.4.4", "owner")).body).toMatchObject({ role: "owner" });
    expect((await auth.login("4.4.4.4", "other")).status).toBe(403);
  });
  it("before the first Sync the member list is empty, so only the owner signs in", async () => {
    const { auth } = make();
    expect((await auth.login("5.5.5.5", "member")).status).toBe(403);
    expect((await auth.login("5.5.5.5", "owner")).status).toBe(200);
  });
  it("workflow endpoint: owner and viewer 200, signed out 401, unknown 404", async () => {
    const { db, auth } = make();
    const bus = new EventBus();
    const api = new Api(db, validateConfig(raw()), bus, {} as never, {} as never, new Notifications(db, bus), { giteaToken: false, claudeToken: false });
    const sid = "11111111-1111-4111-8111-111111111111", path = `/api/sessions/${sid}/workflow`;
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
    db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,'working','tok','/nope','t')").run(sid);
    members = ["m1"];
    for (const [ip, key, role] of [["8.8.8.1", "owner", "owner"], ["8.8.8.2", "member", "viewer"]]) {
      const req = cookieOf(await auth.login(ip, key));
      expect(gateStatus(auth, req, path).status).toBe(0);
      expect(auth.session(req)?.role).toBe(role);
      expect(viewerBlock("GET", path)).toBeNull();
      expect((await api.handle("GET", path, null))?.status).toBe(200);
    }
    expect(gateStatus(auth, { headers: {} } as any, path).status).toBe(401);
    expect((await api.handle("GET", "/api/sessions/nope/workflow", null))?.status).toBe(404);
  });
  it("graph endpoint: owner and viewer 200, signed out 401, unknown 404", async () => {
    const { db, auth } = make();
    const bus = new EventBus();
    const api = new Api(db, validateConfig(raw()), bus, {} as never, {} as never, new Notifications(db, bus), { giteaToken: false, claudeToken: false });
    const sid = "11111111-1111-4111-8111-111111111111", path = `/api/sessions/${sid}/graph`;
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
    db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,'working','tok','/nope','t')").run(sid);
    members = ["m1"];
    for (const [ip, key] of [["8.8.8.3", "owner"], ["8.8.8.4", "member"]]) {
      const req = cookieOf(await auth.login(ip, key));
      expect(gateStatus(auth, req, path).status).toBe(0);
      expect(viewerBlock("GET", path)).toBeNull();
      expect((await api.handle("GET", path, null))?.status).toBe(200);
    }
    expect(gateStatus(auth, { headers: {} } as any, path).status).toBe(401);
    expect((await api.handle("GET", "/api/sessions/nope/graph", null))?.status).toBe(404);
  });
  it("a member removed by a later Sync is signed out: row deleted, page 302 removed, api 401", async () => {
    const { db, auth } = make();
    members = ["m1"];
    const req = cookieOf(await auth.login("6.6.6.6", "member"));
    expect(gateStatus(auth, req, "/api/state").status).toBe(0); // passes the gate, no response written
    members = [];
    expect(auth.session(req)).toBeNull();
    const page = gateStatus(auth, req, "/");
    expect(page.status).toBe(302);
    expect(page.head.location).toBe("/login?reason=removed");
    expect(page.head["set-cookie"]).toMatch(/Max-Age=0/);
    expect(db.prepare("SELECT COUNT(*) n FROM auth_sessions").get()).toEqual({ n: 0 });
    members = ["m1"];
    expect(gateStatus(auth, req, "/api/state")).toMatchObject({ status: 401, body: '{"error":"unauthorized"}' }); // row gone: no reason
  });
  it("a removed member's API request gets 401 and loses the row", async () => {
    const { db, auth } = make();
    members = ["m1"];
    const req = cookieOf(await auth.login("7.7.7.7", "member"));
    members = [];
    expect(gateStatus(auth, req, "/api/state")).toMatchObject({ status: 401, body: '{"error":"unauthorized","reason":"removed"}' });
    expect(db.prepare("SELECT COUNT(*) n FROM auth_sessions").get()).toEqual({ n: 0 });
  });
  it("a legacy row without a Plane user id counts as signed out", async () => {
    const { db, auth } = make();
    const r = await auth.login("8.8.8.8", "owner");
    db.exec("UPDATE auth_sessions SET plane_user_id = NULL");
    expect(auth.session(cookieOf(r))).toBeNull();
    expect(gateStatus(auth, cookieOf(r), "/").head).toEqual({ location: "/login" });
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

describe("viewerBlock", () => {
  it("refuses changes except logout, and the owner-only routes", () => {
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) expect(viewerBlock(m, "/api/tickets/A-1/approve")).toBe(403);
    expect(viewerBlock("POST", "/auth/logout")).toBeNull();
    expect(viewerBlock("POST", "/api/ask")).toBeNull();
    for (const m of ["PUT", "DELETE", "PATCH"]) expect(viewerBlock(m, "/api/ask")).toBe(403);
    expect(viewerBlock("POST", "/api/ask/x")).toBe(403);
    for (const p of ["/api/ask/threads", "/api/ask/threads/abc"]) { expect(viewerBlock("GET", p)).toBeNull(); expect(viewerBlock("DELETE", p)).toBe(403); }
    for (const m of ["GET", "HEAD", "OPTIONS"]) expect(viewerBlock(m, "/api/state")).toBeNull();
    expect(viewerBlock("GET", "/settings")).toBe(302);
    for (const p of ["/api/settings", "/api/audit", "/api/checks", "/api/fixture/state"]) expect(viewerBlock("GET", p)).toBe(403);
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
  it("fixture serves a canned workflow for s-13 and gone for others", () => {
    const f = new Fixture(); f.set("S10");
    expect((fixtureApi(f, "GET", "/api/sessions/s-13/workflow")?.body as any).steps.length).toBeGreaterThan(3);
    expect((fixtureApi(f, "GET", "/api/sessions/s-16/workflow")?.body as any).gone).toBe(true);
  });
  it("fixture serves a canned graph for s-13, gone for others, and replays once", async () => {
    const bus = new EventBus(), got: any[] = [];
    bus.on((e) => e.type === "session.graph" && got.push((e.e as GEvent).k));
    const f = new Fixture(bus); f.set("S10");
    expect((fixtureApi(f, "GET", "/api/sessions/s-13/graph")?.body as any).nodes.some((n: any) => n.id === "review")).toBe(true);
    expect((fixtureApi(f, "GET", "/api/sessions/s-16/graph")?.body as any).gone).toBe(true);
    fixtureApi(f, "GET", "/api/sessions/s-13/graph"); // overlapping replay is ignored
    await new Promise((r) => setTimeout(r, 2200));
    expect(got).toEqual(["spawn", "call", "done", "call", "done", "stop"]);
  });
});
