import { execFile } from "node:child_process";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { expandHome, type Config, type Project } from "./config.ts";
import { withRepoLock, worktreePath } from "./worktree.ts";

const git = promisify(execFile);

/** Non-cone sparse rules: everything except secret-shaped files, so they are never written to disk. */
export const SECRET_GLOBS = [
  "/*", "!.env*", "!**/.env*", "!.npmrc", "!**/.npmrc", "!local.properties", "!**/local.properties",
  "!*.pem", "!*.key", "!*.jks", "!*.keystore", "!*.p12", "!key.properties", "!**/key.properties",
  "!google-services.json", "!**/google-services.json", "!GoogleService-Info.plist", "!**/GoogleService-Info.plist",
  "!*secret*", "!*credential*",
];

const REFRESH_MS = 10 * 60_000;
const refreshed = new Map<string, number>();

/** Dedicated sparse worktree of origin/<base> for the chat; sparse rules are re-applied on every call. */
export async function askWorktree(cfg: Config, p: Project, idle = true): Promise<string> {
  const path = worktreePath(cfg, p, "_ask");
  const repo = expandHome(p.repoPath), ref = `origin/${p.baseBranch}`;
  await withRepoLock(repo, async () => {
    const g = (cwd: string, ...a: string[]) => git("git", ["-C", cwd, ...a]);
    if (!existsSync(path)) {
      mkdirSync(dirname(path), { recursive: true });
      await g(repo, "fetch", "origin", p.baseBranch);
      await g(repo, "worktree", "add", "--no-checkout", "--detach", path, ref);
      await g(path, "sparse-checkout", "set", "--no-cone", ...SECRET_GLOBS);
      await g(path, "checkout", "--detach", ref);
      refreshed.set(path, Date.now());
      return;
    }
    await g(path, "sparse-checkout", "set", "--no-cone", ...SECRET_GLOBS);
    if (idle && Date.now() - (refreshed.get(path) ?? 0) >= REFRESH_MS) {
      await g(repo, "fetch", "origin", p.baseBranch);
      await g(path, "checkout", "--detach", ref);
      refreshed.set(path, Date.now());
    }
  });
  return path;
}

/** True when p, resolved through symlinks, is root or inside it. A missing path is judged by its nearest existing parent. */
export function insideRoot(root: string, p: string): boolean {
  const realRoot = realpathSync(root);
  let cur = resolve(root, p);
  const rest: string[] = [];
  while (!existsSync(cur) && dirname(cur) !== cur) { rest.unshift(cur.slice(dirname(cur).length + 1)); cur = dirname(cur); }
  const r = resolve(realpathSync(cur), ...rest);
  return r === realRoot || r.startsWith(realRoot + sep);
}

const badPattern = (v: unknown) => typeof v === "string" && (isAbsolute(v) || v.split(/[\\/]/).includes("..") || v.startsWith("~"));

/** PreToolUse hook: containment only (secrecy comes from the sparse worktree). `denied` counts blocked calls. */
export function pathGuard(root: string, onDeny?: () => void) {
  return async (input: any) => {
    const ti = input?.tool_input ?? {};
    const path = ti.file_path ?? ti.path ?? ".";
    const bad = typeof path !== "string" || !insideRoot(root, path)
      || (input?.tool_name === "Glob" && badPattern(ti.pattern)) || (input?.tool_name === "Grep" && badPattern(ti.glob));
    if (!bad) return {};
    onDeny?.();
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "outside the repo" } };
  };
}
