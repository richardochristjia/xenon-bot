import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export interface Project {
  planeLabel: string; repoPath: string; giteaRepo: string;
  baseBranch: string; stack: string; color: string;
}
export interface Config {
  host: string; port: number; publicUrl: string;
  owner: { planeUserId: string }; allowedPlaneUserIds: string[];
  plane: { host: string; workspace: string; project: string; profile: string };
  gitea: { host: string; owner: string };
  lavish: { localUrl: string; publicUrl: string };
  worktreeRoot: string; maxConcurrent: number;
  autoSync: { enabled: boolean; minutes: number };
  projects: Project[];
}
export interface Env { giteaToken?: string; claudeOauthToken?: string; cookieSecret: string }

export const LOOPBACK = ["127.0.0.1", "::1", "localhost"];
export const expandHome = (p: string) => (p.startsWith("~") ? homedir() + p.slice(1) : p);

type Obj = Record<string, unknown>;
function need(o: unknown, key: string, type: "string" | "number" | "boolean", path = ""): any {
  const v = (o as Obj | undefined)?.[key];
  if (typeof v !== type) throw new Error(`config: "${path}${key}" must be a ${type}`);
  return v;
}
function obj(o: unknown, key: string, path = ""): Obj {
  const v = (o as Obj | undefined)?.[key];
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`config: "${path}${key}" must be an object`);
  return v as Obj;
}

export function validateConfig(raw: unknown): Config {
  const r = raw as Obj;
  const owner = obj(r, "owner"), plane = obj(r, "plane"), gitea = obj(r, "gitea"),
    lavish = obj(r, "lavish"), auto = obj(r, "autoSync");
  const allowed = r.allowedPlaneUserIds;
  if (!Array.isArray(allowed) || allowed.some((x) => typeof x !== "string"))
    throw new Error(`config: "allowedPlaneUserIds" must be an array of strings`);
  if (!Array.isArray(r.projects) || !r.projects.length) throw new Error(`config: "projects" must be a non-empty array`);
  const maxConcurrent = need(r, "maxConcurrent", "number");
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 5)
    throw new Error(`config: "maxConcurrent" must be an integer 1-5`);
  return {
    host: need(r, "host", "string"), port: need(r, "port", "number"), publicUrl: need(r, "publicUrl", "string"),
    // owner may be empty only on a loopback bind; the bind guard in server.ts enforces that
    owner: { planeUserId: typeof owner.planeUserId === "string" ? owner.planeUserId : "" },
    allowedPlaneUserIds: allowed as string[],
    plane: {
      host: need(plane, "host", "string", "plane."), workspace: need(plane, "workspace", "string", "plane."),
      project: need(plane, "project", "string", "plane."), profile: need(plane, "profile", "string", "plane."),
    },
    gitea: { host: need(gitea, "host", "string", "gitea."), owner: need(gitea, "owner", "string", "gitea.") },
    lavish: { localUrl: need(lavish, "localUrl", "string", "lavish."), publicUrl: need(lavish, "publicUrl", "string", "lavish.") },
    worktreeRoot: need(r, "worktreeRoot", "string"), maxConcurrent,
    autoSync: { enabled: need(auto, "enabled", "boolean", "autoSync."), minutes: need(auto, "minutes", "number", "autoSync.") },
    projects: (r.projects as unknown[]).map((p, i) => {
      const k = `projects[${i}].`;
      return {
        planeLabel: need(p, "planeLabel", "string", k), repoPath: need(p, "repoPath", "string", k),
        giteaRepo: need(p, "giteaRepo", "string", k), baseBranch: need(p, "baseBranch", "string", k),
        stack: need(p, "stack", "string", k), color: need(p, "color", "string", k),
      };
    }),
  };
}

/** Bind guard: a non-loopback host needs a configured owner. Returns an error message or null. */
export function bindGuard(c: Config): string | null {
  return LOOPBACK.includes(c.host) || c.owner.planeUserId
    ? null
    : `xenon: refusing to bind ${c.host}: no login configured (owner.planeUserId)`;
}

export function loadConfig(env = process.env): Config {
  // fixture mode runs without a real config file
  const path = resolve(env.XENON_CONFIG ?? (env.XENON_FIXTURE && !existsSync("xenon.config.json") ? "xenon.config.example.json" : "xenon.config.json"));
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, "utf8")); }
  catch (e) { throw new Error(`config: cannot read ${path}: ${(e as Error).message}`); }
  return validateConfig(raw);
}

export function loadEnv(env = process.env): Env {
  const cookieSecret = env.XENON_COOKIE_SECRET ?? (env.XENON_FIXTURE ? "fixture-secret-not-for-production" : "");
  if (cookieSecret.length < 16) throw new Error(`env: XENON_COOKIE_SECRET must be set (16+ chars)`);
  return { giteaToken: env.GITEA_TOKEN, claudeOauthToken: env.CLAUDE_CODE_OAUTH_TOKEN, cookieSecret };
}
