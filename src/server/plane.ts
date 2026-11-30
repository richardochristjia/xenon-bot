import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { expandHome, type Config } from "./config.ts";

export class PlaneError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export interface PlaneIssue {
  id: string; reference: string; title: string; state: string; priority: string | null;
  url: string; body_html: string | null; labels: string[];
  assignees: { id: string; display_name: string }[]; updated_at: string; created_at?: string | null;
}

export function planeCreatedAt(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!parts || parts[0] !== value) return null;
  const [, y, month, day] = parts;
  const leap = +y % 4 === 0 && (+y % 100 !== 0 || +y % 400 === 0);
  if (+day > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+month - 1]) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const submillis = /\.\d{3}(\d+)/.exec(value)?.[1].replace(/0+$/, "") ?? "";
  return new Date(time).toISOString().replace(/Z$/, `${submillis}Z`);
}

/** Wrapper around the `plane` CLI: always `--json`, always the configured profile. */
export class Plane {
  constructor(private cfg: Config, private bin = process.env.PLANE_BIN ?? "plane") {}

  private run(args: string[], project = this.cfg.plane.project): Promise<any> {
    const { workspace, profile } = this.cfg.plane;
    const env = { ...process.env, PLANE_CLI_PROFILE: expandHome(profile) };
    return new Promise((resolve, reject) => {
      execFile(this.bin, ["--json", ...args, "--project", project, "--workspace", workspace], { env, maxBuffer: 32 * 1024 * 1024 },
        (err, stdout, stderr) => {
          let out: any;
          try { out = JSON.parse(stdout); } catch { /* not JSON */ }
          if (out?.error) return reject(new PlaneError(String(out.error.code ?? "error"), String(out.error.message ?? "")));
          if (err) return reject(new PlaneError("exec", (stderr || err.message).trim()));
          if (out === undefined) return reject(new PlaneError("bad_json", "plane returned non-JSON output"));
          resolve(out);
        });
    });
  }

  issues = async (): Promise<PlaneIssue[]> => (await this.run(["issues", "list", "--all"])).issues ?? [];
  labels = async (): Promise<string[]> => ((await this.run(["labels", "list"])).labels ?? []).map((l: any) => l.name);
  members = async (): Promise<{ id: string; display_name: string }[]> => (await this.run(["projects", "members"])).members ?? [];

  /** One issue with its `assets`, `page_links` and `body_html`; `issues list` has neither of the first two. */
  view = async (ref: string): Promise<any> => (await this.run(["issues", "view", ref])).issue ?? {};
  /** Writes the asset under its own name into `dir`; returns the written path from the CLI's `output`. */
  downloadAsset = async (ref: string, assetId: string, dir: string): Promise<string | undefined> =>
    (await this.run(["issues", "assets", "download", ref, "--asset", assetId, "--output", `${dir}/`])).output;
  /** `project` may be a project UUID from a pasted page URL; defaults to the configured project. */
  page = async (pageId: string, project?: string): Promise<any> => (await this.run(["pages", "view", pageId], project)).page ?? {};

  state = (ref: string, state: string) => this.run(["issues", "state", ref, "--state", state]);
  /** Comments go through a temp file so the body never touches argv quoting. */
  async comment(ref: string, text: string) {
    const dir = mkdtempSync(join(tmpdir(), "xenon-comment-")), file = join(dir, "body.md");
    writeFileSync(file, text);
    try { return await this.run(["issues", "comment", ref, "--body-file", file]); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
}
