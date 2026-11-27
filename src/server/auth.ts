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

export class Auth {
  private fails = new Map<string, number[]>();
  constructor(private db: DB, private cfg: Config, private secret: string, private fixture = false) {}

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

  /** Session lookup from the request cookie; null when absent, unknown or expired. */
  session(req: IncomingMessage): { displayName: string } | null {
    const m = /(?:^|;\s*)xenon_session=([^;]+)/.exec(req.headers.cookie ?? "");
    if (!m) return null;
    const row = this.db.prepare("SELECT display_name, expires_at FROM auth_sessions WHERE id_hash = ?")
      .get(this.hash(m[1])) as { display_name: string; expires_at: number } | undefined;
    return row && row.expires_at > Date.now() ? { displayName: row.display_name } : null;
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
    if (this.fixture) return this.start({ id: this.cfg.owner.planeUserId, display_name: "Fixture Owner" }, token === "fixture" ? null : fail(401, "invalid_token"));
    let res: Response;
    try {
      res = await fetch(new URL("/api/v1/users/me/", this.cfg.plane.host), { headers: { "X-API-Key": token } });
    } catch {
      return { status: 502, body: { error: "plane_unreachable" } };
    }
    if (res.status === 401 || res.status === 403) return fail(401, "invalid_token");
    if (!res.ok) return { status: 502, body: { error: "plane_unreachable" } };
    const me = (await res.json()) as { id?: string; display_name?: string };
    if (!me.id || me.id !== this.cfg.owner.planeUserId) return fail(403, "not_allowed");
    return this.start(me, null);
  }

  private start(me: { id?: string; display_name?: string }, failed: { status: number; body: object } | null) {
    if (failed) return failed;
    const id = randomBytes(32).toString("base64url");
    const now = Date.now();
    this.db.prepare("INSERT INTO auth_sessions (id_hash, created_at, expires_at, display_name) VALUES (?,?,?,?)")
      .run(this.hash(id), now, now + MAX_AGE * 1000, me.display_name ?? "owner");
    audit(this.db, me.display_name ?? "owner", "login", "");
    return { status: 200, body: { displayName: me.display_name ?? "owner" }, cookie: this.cookie(id, MAX_AGE) };
  }

  logout(req: IncomingMessage) {
    const m = /(?:^|;\s*)xenon_session=([^;]+)/.exec(req.headers.cookie ?? "");
    if (m) this.db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(this.hash(m[1]));
    return this.cookie("", 0);
  }

  /**
   * Middleware for the HTTP handler. Returns true when the request may continue.
   * Pages redirect to /login, API gets 401. `/auth/login` and `/internal/hooks/*`
   * (token-guarded elsewhere) are exempt, plus the login page and its static assets.
   */
  gate(req: IncomingMessage, res: ServerResponse, path: string): boolean {
    if (path === "/auth/login" || path.startsWith("/_next/") || path.startsWith("/internal/hooks/") || path === "/login") return true;
    if (this.session(req)) return true;
    if (path.startsWith("/api/") || path.startsWith("/auth/")) {
      res.writeHead(401, { "content-type": "application/json" }).end('{"error":"unauthorized"}');
    } else {
      res.writeHead(302, { location: "/login" }).end();
    }
    return false;
  }
}
