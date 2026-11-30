import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Config } from "./config.ts";
import { LOOPBACK } from "./config.ts";
import type { DB } from "./db.ts";
import { audit } from "./audit.ts";

const COOKIE = "xenon_session";
const MAX_AGE = 7 * 24 * 3600;
const FAIL_LIMIT = 5, FAIL_WINDOW_MS = 60_000;
const LOCAL_PEERS = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

/** Rate-limit key: behind the local nginx every peer is loopback, so trust its X-Real-IP only then. */
export function clientIp(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "unknown";
  const real = req.headers["x-real-ip"];
  return LOCAL_PEERS.includes(peer) && typeof real === "string" && real ? real : peer;
}

const cookieId = (req: IncomingMessage) => /(?:^|;\s*)xenon_session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];

export type Role = "owner" | "viewer";

/** What a viewer may not do: 403 on any change, 302 home from the Settings page; null lets the request through. */
export function viewerBlock(method: string, path: string): 302 | 403 | null {
  if (path === "/settings") return 302;
  if (path === "/api/settings" || path === "/api/audit" || path === "/api/checks" || path === "/api/fixture/state") return 403;
  return ["GET", "HEAD", "OPTIONS"].includes(method) || path === "/auth/logout" || (method === "POST" && path === "/api/ask") ? null : 403;
}

export class Auth {
  private fails = new Map<string, number[]>();
  constructor(private db: DB, private cfg: Config, private secret: string, private members: () => string[] = () => [], private fixture = false) {}

  /** Owner is checked first so an owner who is also a project member stays owner. */
  private roleOf(userId: string): Role | null {
    return userId === this.cfg.owner.planeUserId ? "owner" : this.members().includes(userId) ? "viewer" : null;
  }

  private hash(token: string) { return createHmac("sha256", this.secret).update(token).digest("hex"); }

  private recentFails(ip: string) {
    const now = Date.now();
    const l = (this.fails.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
    this.fails.set(ip, l);
    return l;
  }

  private cookie(value: string, maxAge: number) {
    // Secure cookies are not set over plain http, which is only allowed for loopback/localhost publicUrl
    const secure = this.cfg.publicUrl.startsWith("http://") && LOOPBACK.some((h) => this.cfg.publicUrl.includes(`//${h}`)) ? "" : "; Secure";
    return `${COOKIE}=${value}; HttpOnly${secure}; SameSite=Lax; Max-Age=${maxAge}; Path=/`;
  }

  /** Row for the request cookie with its role re-derived now; null when absent, unknown, expired or without a Plane user id. */
  private lookup(req: IncomingMessage) {
    const id = cookieId(req);
    if (!id) return null;
    const row = this.db.prepare("SELECT id_hash, display_name, expires_at, plane_user_id FROM auth_sessions WHERE id_hash = ?")
      .get(this.hash(id)) as { id_hash: string; display_name: string; expires_at: number; plane_user_id: string | null } | undefined;
    const userId = row?.plane_user_id;
    if (!row || !userId || row.expires_at <= Date.now()) return null;
    return { row, userId, role: this.roleOf(userId) };
  }

  /** Session from the request cookie; null when signed out or the user is no longer owner or member. */
  session(req: IncomingMessage): { displayName: string; userId: string; role: Role } | null {
    const l = this.lookup(req);
    return l?.role ? { displayName: l.row.display_name, userId: l.userId, role: l.role } : null;
  }

  /** POST /auth/login {token}. The token is used once and never stored or logged. */
  async login(ip: string, token: unknown): Promise<{ status: number; body: object; cookie?: string }> {
    if (this.recentFails(ip).length >= FAIL_LIMIT) return { status: 429, body: { error: "rate_limited" } };
    const fail = (status: number, error: string) => {
      this.recentFails(ip).push(Date.now());
      audit(this.db, "anonymous", "login", error, false);
      return { status, body: { error } };
    };
    if (typeof token !== "string" || !token) return fail(400, "invalid_token");
    if (this.fixture) {
      if (token === "fixture") return this.start({ id: this.cfg.owner.planeUserId, display_name: "Fixture Owner" }, "owner");
      if (token === "fixture-viewer") return this.start({ id: "fixture-viewer", display_name: "Fixture Viewer" }, "viewer");
      return token === "fixture-outsider" ? fail(403, "not_allowed") : fail(401, "invalid_token");
    }
    let res: Response;
    try {
      res = await fetch(new URL("/api/v1/users/me/", this.cfg.plane.host), { headers: { "X-API-Key": token } });
    } catch {
      return { status: 502, body: { error: "plane_unreachable" } };
    }
    if (res.status === 401 || res.status === 403) return fail(401, "invalid_token");
    if (!res.ok) return { status: 502, body: { error: "plane_unreachable" } };
    const me = (await res.json()) as { id?: string; display_name?: string };
    const role = me.id ? this.roleOf(me.id) : null;
    if (!me.id || !role) return fail(403, "not_allowed");
    return this.start({ id: me.id, display_name: me.display_name }, role);
  }

  private start(me: { id: string; display_name?: string }, role: Role) {
    const id = randomBytes(32).toString("base64url");
    const now = Date.now();
    const name = me.display_name ?? "owner";
    this.db.prepare("INSERT INTO auth_sessions (id_hash, created_at, expires_at, display_name, plane_user_id) VALUES (?,?,?,?,?)")
      .run(this.hash(id), now, now + MAX_AGE * 1000, name, me.id);
    audit(this.db, `${name} (${me.id})`, "login", "");
    return { status: 200, body: { displayName: name, role }, cookie: this.cookie(id, MAX_AGE) };
  }

  logout(req: IncomingMessage) {
    const id = cookieId(req);
    if (id) this.db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(this.hash(id));
    return this.cookie("", 0);
  }

  /**
   * Middleware for the HTTP handler. Returns true when the request may continue.
   * Pages redirect to /login, API gets 401. `/auth/login` and `/internal/hooks/*`
   * (token-guarded elsewhere) are exempt, plus the login page and its static assets.
   */
  gate(req: IncomingMessage, res: ServerResponse, path: string): boolean {
    if (path === "/auth/login" || path.startsWith("/_next/") || path.startsWith("/internal/hooks/") || path === "/login" || path === "/icon.svg") return true;
    const l = this.lookup(req);
    if (l?.role) return true;
    // A member removed by a later Sync: drop the row and tell the page why.
    if (l) this.db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(l.row.id_hash);
    if (path.startsWith("/api/") || path.startsWith("/auth/")) {
      res.writeHead(401, { "content-type": "application/json" }).end(l ? '{"error":"unauthorized","reason":"removed"}' : '{"error":"unauthorized"}');
    } else {
      res.writeHead(302, l ? { location: "/login?reason=removed", "set-cookie": this.cookie("", 0) } : { location: "/login" }).end();
    }
    return false;
  }
}
