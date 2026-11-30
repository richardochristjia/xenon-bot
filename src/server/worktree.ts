import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { expandHome, type Config, type Project } from "./config.ts";

const git = promisify(execFile);

export const worktreePath = (cfg: Config, p: Project, ref: string) => join(expandHome(cfg.worktreeRoot), p.giteaRepo, ref);

const locks = new Map<string, Promise<unknown>>();

/** One git fetch/worktree-add at a time per repo; a failed run does not block the next. */
export function withRepoLock<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(repo) ?? Promise.resolve()).then(fn, fn);
  locks.set(repo, run.catch(() => {}));
  return run;
}

/** Detached worktree at the fetched tip of origin/<base>; reused when it already exists. */
export async function ensureWorktree(cfg: Config, p: Project, ref: string): Promise<string> {
  const path = worktreePath(cfg, p, ref);
  if (existsSync(path)) return path;
  const repo = expandHome(p.repoPath);
  mkdirSync(dirname(path), { recursive: true });
  await withRepoLock(repo, async () => {
    await git("git", ["-C", repo, "fetch", "origin", p.baseBranch]);
    await git("git", ["-C", repo, "worktree", "add", "--detach", path, `origin/${p.baseBranch}`]);
  });
  return path;
}
