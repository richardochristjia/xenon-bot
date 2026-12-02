import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "node:url";
import next from "next";
import { WebSocketServer } from "ws";
import { bindGuard, loadConfig, loadEnv } from "./src/server/config.ts";
import { openDb } from "./src/server/db.ts";
import { Auth, clientIp, viewerBlock } from "./src/server/auth.ts";
import { EventBus } from "./src/server/events.ts";
import { Fixture, fixtureApi, fixtureAsk, fixtureTerminal } from "./src/server/fixture.ts";
import { Plane } from "./src/server/plane.ts";
import { Sync } from "./src/server/sync.ts";
import { Ask, askRoute } from "./src/server/ask.ts";
import { askThread, getThread, listThreads, threadProject } from "./src/server/ask-threads.ts";
import { Draft } from "./src/server/draft.ts";
import { Tickets } from "./src/server/tickets.ts";
import { Writeback } from "./src/server/writeback.ts";
import { HostRunner } from "./src/server/runner.ts";
import { Hooks } from "./src/server/hooks.ts";
import { Sessions } from "./src/server/sessions.ts";
import { Thumbnailer } from "./src/server/thumbnail.ts";
import { Detectors } from "./src/server/detectors.ts";
import { Gitea } from "./src/server/gitea.ts";
import { Notifications } from "./src/server/notifications.ts";
import { Api } from "./src/server/api.ts";

if (process.env.XENON_FIXTURE !== "1") {
  try { process.loadEnvFile(); } catch { /* no .env */ }
}
const cfg = loadConfig();
const guard = bindGuard(cfg);
if (guard) { console.error(guard); process.exit(2); }
const env = loadEnv();
const fixtureMode = process.env.XENON_FIXTURE === "1";
const dev = process.env.NODE_ENV !== "production";

const db = openDb(fixtureMode ? ":memory:" : join(process.cwd(), "data", "xenon.db"));
const auth = new Auth(db, cfg, env.cookieSecret, () => (fixtureMode ? ["fixture-viewer"] : sync.members()), fixtureMode);
const bus = new EventBus();
const fixture = fixtureMode ? new Fixture(bus) : null;
const plane = new Plane(cfg);
const sync = new Sync(db, cfg, plane, bus);
const writeback = new Writeback(db, plane, bus);
const { spawn } = await import("node-pty");
const sessions = new Sessions(db, cfg, sync, writeback, new HostRunner(spawn as never), bus, { dataDir: join(process.cwd(), "data"), port: cfg.port });
const hooks = new Hooks(db, bus);
const tickets = new Tickets(db, sync, new Draft(db, cfg, env, bus, undefined, undefined, plane), writeback, sessions, bus);
const gitea = new Gitea(db, cfg, env.giteaToken, bus, writeback);
const notes = new Notifications(db, bus);
const detectors = new Detectors(db, cfg, bus, new Thumbnailer(join(process.cwd(), "data")));
sessions.onOutput.add((sid, data) => void detectors.onOutput(sid, data).catch(() => {}));
sessions.beforeEnd = (ref) => gitea.check(ref);
sessions.recover(); // after Notifications and the exit hooks exist, so its events and resumed exits are handled
const ask = new Ask(cfg, env);
const api = new Api(db, cfg, bus, sync, gitea, notes, { giteaToken: !!env.giteaToken, claudeToken: !!env.claudeOauthToken });
if (!fixtureMode) { sync.startAutoSync(); detectors.start(); gitea.start(); }

const app = next({ dev, hostname: cfg.host, port: cfg.port });
await app.prepare();
const handle = app.getRequestHandler();
const upgradeNext = app.getUpgradeHandler();
const wss = new WebSocketServer({ noServer: true });

const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) =>
  res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));

// a page on a sibling host (lavish.<domain>) is same-site, so the Lax cookie alone does not stop it
const origin = new URL(cfg.publicUrl).origin;
const foreignOrigin = (req: IncomingMessage) => !!req.headers.origin && req.headers.origin !== origin;

const bodies = new WeakMap<IncomingMessage, Promise<any>>(); // several route groups may ask for the same body
const readJson = (req: IncomingMessage): Promise<any> => bodies.get(req) ?? (bodies.set(req, readBody(req)), bodies.get(req)!);
async function readBody(req: IncomingMessage): Promise<any> {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 64 * 1024) throw new Error("body too large"); }
  try { return s ? JSON.parse(s) : {}; } catch { return {}; }
}

const bodyOf = (req: IncomingMessage) => (req.method === "GET" ? {} : readJson(req));

const server = createServer(async (req, res) => {
  const url = parse(req.url ?? "/", true);
  const path = url.pathname ?? "/";
  try {
    if (!auth.gate(req, res, path)) return;
    const me = auth.session(req);
    const blocked = me?.role === "viewer" ? viewerBlock(req.method ?? "GET", path) : null;
    if (blocked === 302) return void res.writeHead(302, { location: "/" }).end();
    if (blocked) return json(res, 403, { error: "forbidden" });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method ?? "GET") && !path.startsWith("/internal/hooks/") && foreignOrigin(req))
      return json(res, 403, { error: "bad_origin" });
    if (path === "/api/ask" && req.method === "POST" && me) {
      const b = await readJson(req), ac = new AbortController();
      const project = threadProject(db, me.userId, b.threadId, b.project); // the audit row names the project the agent reads
      const gen = askThread(db, me.userId, b.threadId, b.question,
        (resume, p) => fixture ? fixtureAsk(resume) : ask.ask({ user: me.userId, project: p, question: b.question, resume, signal: ac.signal }), project);
      return await askRoute(gen, db, `${me.displayName} (${me.userId})`, project, res, ac);
    }
    if (path === "/api/ask/threads" && req.method === "GET" && me) return json(res, 200, { threads: listThreads(db, me.userId) });
    const th = path.match(/^\/api\/ask\/threads\/([\w-]{1,100})$/);
    if (th && req.method === "GET" && me) {
      const t = getThread(db, me.userId, th[1]);
      if (!t) return json(res, 404, { error: "not_found" });
      const { session: _s, ...pub } = t; // the agent session id stays server side
      return json(res, 200, pub);
    }
    if (path === "/auth/login" && req.method === "POST") {
      const r = await auth.login(clientIp(req), (await readJson(req)).token);
      return json(res, r.status, r.body, r.cookie ? { "set-cookie": r.cookie } : {});
    }
    if (path === "/auth/logout" && req.method === "POST") return json(res, 200, {}, { "set-cookie": auth.logout(req) });
    if (path === "/api/state") return json(res, 200, { ...(fixture?.state() ?? api.state()), me: me?.displayName, role: me?.role });
    if (fixture && path.startsWith("/api/")) {
      if (path === "/api/fixture/state") {
        if (!fixture.set(String(url.query.id))) return json(res, 400, { error: "unknown scenario" });
        return json(res, 200, fixture.state());
      }
      const r = fixtureApi(fixture, req.method ?? "GET", path);
      return r ? json(res, r.status, r.body) : json(res, 404, { error: "not_found" });
    }
    if (path === "/api/sync" && req.method === "POST") {
      const r = await sync.sync();
      await gitea.syncMerged();
      return json(res, 200, r);
    }
    const thumb = path.match(/^\/api\/thumbs\/([\w-]+)\.png$/);
    if (thumb && req.method === "GET") {
      const f = join(process.cwd(), "data", "thumbs", `${thumb[1]}.png`);
      if (!existsSync(f)) return json(res, 404, { error: "not_found" });
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-cache" });
      return void createReadStream(f).pipe(res);
    }
    if (path.startsWith("/api/")) {
      const r = await api.handle(req.method ?? "GET", path, await bodyOf(req));
      if (r) return json(res, r.status, r.body);
    }
    if (path === "/api/plane-check") return json(res, 200, { check: sync.lastCheck(), blocked: sync.draftBlockReason() });
    if (path.startsWith("/api/tickets/")) {
      const r = await tickets.handle(req.method ?? "GET", path, await bodyOf(req));
      if (r) return json(res, r.status, r.body);
    }
    const retry = path.match(/^\/api\/writebacks\/(\d+)\/retry$/);
    if (retry && req.method === "POST") {
      const id = await writeback.retry(Number(retry[1]));
      return id === null ? json(res, 404, { error: "not_found" }) : json(res, 200, { id });
    }
    const hook = path.match(/^\/internal\/hooks\/([^/]+)$/);
    if (hook && req.method === "POST") {
      const token = req.headers["x-hook-token"];
      return json(res, hooks.handle(hook[1], Array.isArray(token) ? token[0] : token, await readJson(req)), {});
    }
    if (path.startsWith("/api/sessions/")) {
      const r = await sessions.handle(req.method ?? "GET", path);
      if (r) return json(res, r.status, r.body);
    }
    if (path.startsWith("/api/") || path.startsWith("/auth/") || path.startsWith("/internal/")) return json(res, 404, { error: "not_found" });
    await handle(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: "internal" });
  }
});

server.on("upgrade", (req, socket, head) => {
  const path = parse(req.url ?? "/").pathname ?? "/";
  if (path === "/ws/events" || path.startsWith("/ws/terminal/")) {
    const me = auth.session(req);
    if (!me) { socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); return socket.destroy(); }
    if (foreignOrigin(req)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); return socket.destroy(); }
    if (path === "/ws/events") return bus.attach(wss, req, socket, head);
    if (fixture) return fixtureTerminal(wss, req, socket, head, me.role === "viewer");
    return sessions.attachTerminal(wss, req, socket, head, path.slice("/ws/terminal/".length), me.role === "viewer");
  }
  if (dev) return void upgradeNext(req, socket, head); // Next HMR
  socket.destroy();
});

server.listen(cfg.port, cfg.host, () => console.log(`xenon: listening on http://${cfg.host}:${cfg.port}${fixtureMode ? " (fixture)" : ""}`));
