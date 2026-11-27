/** Minimal slice of node-pty's IPty that the runner needs (injectable for tests). */
export interface PtyLike {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(cb: (data: string) => void): unknown;
  onExit(cb: (e: { exitCode: number }) => void): unknown;
}
export type SpawnFn = (file: string, args: string[], opts: { cwd: string; cols: number; rows: number; env: Record<string, string> }) => PtyLike;

export interface RunOpts {
  sid: string; cwd: string; settingsPath: string; model: string; ref: string;
  /** first prompt for a fresh session; omitted when resuming */
  firstPrompt?: string; resume?: boolean;
}
export interface RunHandle {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  scrollback(): string;
  onData(cb: (data: string) => void): () => void;
}
/** Room for a container runner later; only HostRunner exists. */
export interface SessionRunner { start(o: RunOpts, onExit: (code: number) => void): RunHandle }

export const SCROLLBACK_BYTES = 2 * 1024 * 1024;
const ENV_KEYS = ["PATH", "HOME", "USER", "SHELL", "LANG", "PLANE_CLI_PROFILE", "GITEA_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];

/** Exact allowlist: never ANTHROPIC_API_KEY or anything else from the server's environment. */
export function ptyEnv(src: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = { TERM: "xterm-256color" };
  for (const k of ENV_KEYS) if (src[k]) env[k] = src[k]!;
  return env;
}

export class HostRunner implements SessionRunner {
  constructor(private spawn: SpawnFn, private src: Record<string, string | undefined> = process.env) {}

  start(o: RunOpts, onExit: (code: number) => void): RunHandle {
    const args = o.resume
      ? ["--resume", o.sid, "--settings", o.settingsPath, "--model", o.model]
      : ["--session-id", o.sid, "--settings", o.settingsPath, "--model", o.model, "-n", o.ref, o.firstPrompt ?? ""];
    const pty = this.spawn("claude", args, { cwd: o.cwd, cols: 120, rows: 32, env: ptyEnv(this.src) });
    let buf = "";
    const subs = new Set<(d: string) => void>();
    pty.onData((d) => {
      buf += d;
      // shortcut: trims by UTF-16 units, not bytes; fine for a 2 MB replay cap
      if (buf.length > SCROLLBACK_BYTES) buf = buf.slice(buf.length - SCROLLBACK_BYTES);
      for (const s of subs) s(d);
    });
    pty.onExit((e) => onExit(e.exitCode));
    return {
      write: (d) => pty.write(d),
      resize: (c, r) => pty.resize(c, r),
      kill: () => pty.kill(),
      scrollback: () => buf,
      onData: (cb) => (subs.add(cb), () => void subs.delete(cb)),
    };
  }
}
