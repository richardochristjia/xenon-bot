import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { expandHome, LOOPBACK, validateConfig, type Config } from "./config.ts";

export interface Check { name: string; ok: boolean; hint: string }
interface Run { code: number; out: string }

const sh = (cmd: string, args: string[], cwd?: string, env = process.env): Promise<Run> =>
  new Promise((res) => execFile(cmd, args, { cwd, env, timeout: 15000 }, (e, out, err) =>
    res({ code: e ? ((e as any).code === "ENOENT" ? 127 : 1) : 0, out: out + err })));

/** Runs every prerequisite check; `raw` is the parsed config file. Stubs go in via PLANE_BIN / CLAUDE_BIN / GITEA fetch. */
export async function doctor(raw: unknown, env = process.env, fetchFn: typeof fetch = fetch): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, hint: string) => out.push({ name, ok, hint: ok ? "" : hint });
  let cfg: Config;
  try { cfg = validateConfig(raw); add("config valid", true, ""); }
  catch (e) { add("config valid", false, `${(e as Error).message}; fix xenon.config.json`); return out; }

  add("node >= 22", Number(process.versions.node.split(".")[0]) >= 22, "install Node 22 or newer");
  const claude = env.CLAUDE_BIN ?? "claude", plane = env.PLANE_BIN ?? "plane";
  add("claude CLI", (await sh(claude, ["--version"], undefined, env)).code === 0, "install Claude Code and put `claude` on PATH");
  add("claude auth", !!env.CLAUDE_CODE_OAUTH_TOKEN || existsSync(expandHome("~/.claude/.credentials.json")) || existsSync(expandHome("~/.claude.json")),
    "run `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN in .env");
  let trusted = false;
  try {
    const projects = JSON.parse(readFileSync(expandHome(env.CLAUDE_CONFIG ?? "~/.claude.json"), "utf8")).projects ?? {};
    for (let d = expandHome(cfg.worktreeRoot); !trusted; d = dirname(d)) {
      trusted = projects[d]?.hasTrustDialogAccepted === true;
      if (dirname(d) === d) break;
    }
  } catch { /* no or unreadable config: untrusted */ }
  add("worktree root trusted", trusted, `run \`claude\` once in ${cfg.worktreeRoot} and accept the trust prompt, so sessions start without the dialog`);
  add("ANTHROPIC_API_KEY absent", !env.ANTHROPIC_API_KEY, "unset ANTHROPIC_API_KEY so sessions bill the Claude plan");
  add("plane CLI", (await sh(plane, ["--version"], undefined, env)).code === 0, "install plane-cli (>= f953eb9) and put `plane` on PATH");
  const auth = await sh(plane, ["--json", "auth", "status"], undefined, { ...env, PLANE_CLI_PROFILE: expandHome(cfg.plane.profile) });
  add("plane auth is owner", auth.code === 0 && !!cfg.owner.planeUserId && auth.out.includes(cfg.owner.planeUserId),
    `log in with the plane profile ${cfg.plane.profile} as the owner (owner.planeUserId)`);

  for (const p of cfg.projects) {
    const repo = expandHome(p.repoPath);
    const git = await sh("git", ["rev-parse", `origin/${p.baseBranch}`], repo);
    add(`repo ${p.planeLabel}`, git.code === 0, `clone ${p.giteaRepo} to ${p.repoPath} and run \`git fetch origin ${p.baseBranch}\``);
    if (!env.GITEA_TOKEN) { add(`gitea ${p.giteaRepo}`, false, "set GITEA_TOKEN in .env"); continue; }
    let ok = false;
    try { ok = (await fetchFn(`${cfg.gitea.host}/api/v1/repos/${cfg.gitea.owner}/${p.giteaRepo}`, { headers: { Authorization: `token ${env.GITEA_TOKEN}` } })).ok; } catch { /* unreachable */ }
    add(`gitea ${p.giteaRepo}`, ok, "check GITEA_TOKEN has read access to the repo and the Gitea host is reachable");
  }

  const labels = await sh(plane, ["--json", "labels", "list", "--project", cfg.plane.project, "--workspace", cfg.plane.workspace], undefined, { ...env, PLANE_CLI_PROFILE: expandHome(cfg.plane.profile) });
  let have: string[] = [];
  try { have = (JSON.parse(labels.out).labels ?? []).map((l: any) => l.name); } catch { /* plane failed */ }
  const missing = cfg.projects.map((p) => p.planeLabel).filter((l) => !have.includes(l));
  add("plane labels", labels.code === 0 && !missing.length, `create labels in Frontend Work: ${missing.join(", ") || "(plane call failed)"}`);

  let lav = false;
  try { await fetchFn(cfg.lavish.localUrl); lav = true; } catch { /* down */ }
  add("lavish reachable", lav, `start Lavish so ${cfg.lavish.localUrl} answers`);

  let chromium = false;
  try { chromium = existsSync((await import("playwright")).chromium.executablePath()); } catch { /* no playwright */ }
  add("playwright chromium", chromium, "run `npx playwright install chromium`");
  add("bind safe", LOOPBACK.includes(cfg.host) || !!cfg.owner.planeUserId, "set owner.planeUserId before binding a non-loopback host");
  return out;
}

export const format = (cs: Check[]) => cs.map((c) => (c.ok ? `OK   ${c.name}` : `FAIL ${c.name}: ${c.hint}`)).join("\n");
