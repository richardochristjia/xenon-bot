import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { Config, Env, Project } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { audit } from "./audit.ts";
import { ensureWorktree } from "./worktree.ts";

export interface DraftResult {
  kind: "prompt" | "needs_info"; model: "sonnet" | "opus";
  confidence: "low" | "medium" | "high"; openQuestions: string[]; filesLookedAt: string[];
  prompt: string; planeComment: string;
}
/** The part of `Plane` the draft step uses to fetch ticket materials: tests inject a fake. */
export interface PlaneMaterials {
  view(ref: string): Promise<any>;
  downloadAsset(ref: string, assetId: string, dir: string): Promise<string | undefined>;
  page(pageId: string, project?: string): Promise<any>;
}

const MAX_FILES = 10, MAX_BYTES = 20 * 1024 * 1024, MAX_PAGES = 10;

/** Seam over the Agent SDK `query`: tests inject a fake. */
export type QueryFn = (p: { prompt: string; options: Record<string, unknown> }) => AsyncIterable<any>;

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["kind", "model", "confidence", "openQuestions", "filesLookedAt", "prompt", "planeComment"],
  properties: {
    kind: { enum: ["prompt", "needs_info"] }, model: { enum: ["sonnet", "opus"] },
    confidence: { enum: ["low", "medium", "high"] },
    openQuestions: { type: "array", items: { type: "string" } }, filesLookedAt: { type: "array", items: { type: "string" } },
    prompt: { type: "string" }, planeComment: { type: "string" },
  },
};

const SYSTEM = `You are Xenon, a read-only drafting agent. Read the ticket and the repository in your working directory, answering from code only, and return either a brief (kind "prompt") or the questions blocking one (kind "needs_info", with a planeComment to post on the ticket). The brief is plain text of about 150 words for a developer who will plan the work next. Do not name any skill or slash command. Cover, in order: the goal in the ticket's own terms; the relevant code as file:line with why each place matters; what the code already does versus what the ticket asks for; open points. A title-only ticket with no description leans needs_info. When the prompt lists ticket materials, read them before drafting, cite their paths in the brief, and raise any unavailable ones as open points.`;

export const DRAFT_TOOLS = ["Read", "Grep", "Glob"];

/** Only these reach the draft agent; ANTHROPIC_API_KEY is never among them (billing rule). */
export function draftEnv(src: NodeJS.ProcessEnv, env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "USER", "SHELL", "LANG"]) if (src[k]) out[k] = src[k]!;
  if (env.claudeOauthToken) out.CLAUDE_CODE_OAUTH_TOKEN = env.claudeOauthToken;
  return out;
}

class DraftUsageLimitError extends Error {
  constructor(reset?: string) {
    super(`Claude usage limit reached. Try again ${reset ? `after ${reset}` : "later"}.`);
  }
}

function rateLimitEventReset(seconds: unknown): string | undefined {
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds)) return;
  const reset = seconds * 1000, now = Date.now();
  if (reset <= now || reset > now + 32 * 24 * 60 * 60 * 1000) return;
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
  }).format(Math.ceil(reset / 60_000) * 60_000);
}

function assistantRateLimitReset(text: unknown): string | undefined {
  if (typeof text !== "string" || text.length > 128) return;
  const match = /^You've hit your (?:\d{1,2}-hour|weekly) limit · resets ((?:1[0-2]|[1-9])(?::[0-5]\d)?(?:am|pm)) \(([A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*)\)$/.exec(text.trim());
  if (!match) return;
  const [, time, timeZone] = match;
  try { new Intl.DateTimeFormat("en", { timeZone }); } catch { return; }
  return `${time} (${timeZone})`;
}

const errorCode = (e: unknown) => (e as { code?: string })?.code ?? (e instanceof Error ? e.message : "error");

export class Draft {
  constructor(private db: DB, private cfg: Config, private env: Env, private bus: EventBus,
    private queryFn: QueryFn = sdkQuery as unknown as QueryFn, private ensureWt = ensureWorktree, private plane?: PlaneMaterials) {}

  /** Label rule: runs before any SDK call. Returns the needs_info draft, or the project to draft in. */
  labelRule(labels: string[]): { block: { kind: "no_label" | "multiple_labels"; comment: string } } | { project: Project } {
    const reg = this.cfg.projects.filter((p) => labels.includes(p.planeLabel));
    if (reg.length === 1) return { project: reg[0] };
    if (!reg.length) return { block: { kind: "no_label", comment: `Add one of: ${this.cfg.projects.map((p) => p.planeLabel).join(", ")}` } };
    return { block: { kind: "multiple_labels", comment: `This ticket is labelled ${reg.map((p) => p.planeLabel).join(" and ")}. Each session works in one repo, so please split it into one ticket per repo.` } };
  }

  async draft(ref: string, actor = "owner"): Promise<void> {
    const t = this.db.prepare("SELECT * FROM tickets WHERE ref = ?").get(ref) as any;
    if (!t) throw new Error(`unknown ticket ${ref}`);
    audit(this.db, actor, "draft", ref);
    this.db.prepare("UPDATE tickets SET milestone='drafting' WHERE ref = ?").run(ref);
    this.bus.emit({ type: "draft.progress", ref });
    try {
      const rule = this.labelRule(JSON.parse(t.labels));
      if ("block" in rule) return this.save(t, { kind: "needs_info", model: "sonnet", confidence: "high",
        openQuestions: [], filesLookedAt: [], prompt: "", planeComment: rule.block.comment }, rule.block.kind);
      const wt = await this.ensureWt(this.cfg, rule.project, ref);
      this.save(t, await this.runAgent(t, rule.project, wt, await this.materials(t, wt)));
    } catch (e) {
      // back to new so the owner can retry; the error shows as a toast
      this.db.prepare("UPDATE tickets SET milestone='new' WHERE ref = ?").run(ref);
      const message = e instanceof DraftUsageLimitError ? e.message : "Couldn't draft this ticket. Try Draft prompt again.";
      this.bus.emit({ type: "draft.failed", ref, message });
      throw e;
    }
  }

  /** Rebuilds `<wt>/.xenon/` from the ticket's attachments and pages; returns the prompt block ("" when there is nothing). Plane failures never block the draft. */
  private async materials(t: any, wt: string): Promise<string> {
    if (!this.plane) return "";
    const root = join(wt, ".xenon"), attDir = join(root, "attachments"), pageDir = join(root, "pages");
    rmSync(root, { recursive: true, force: true });
    mkdirSync(attDir, { recursive: true }); mkdirSync(pageDir, { recursive: true });
    writeFileSync(join(root, ".gitignore"), "*\n");
    let v: any;
    try { v = await this.plane.view(t.ref); } catch {
      return "Ticket materials: could not be loaded from Plane. Raise this as an open point.";
    }
    const files: string[] = [], skipped: string[] = [], unavailable: string[] = [];
    let count = 0, bytes = 0;
    for (const a of v.assets ?? []) {
      const name = basename(String(a.name ?? "")), size = Number(a.size) || 0;
      if (!name || name === "." || name === "..") { skipped.push(`attachment ${a.id}: unsafe file name`); continue; }
      if (count >= MAX_FILES) { skipped.push(`${name}: over the ${MAX_FILES}-file cap`); continue; }
      if (bytes + size > MAX_BYTES) { skipped.push(`${name}: over the 20 MB cap`); continue; }
      count++; bytes += size;
      try {
        const out = await this.plane.downloadAsset(t.ref, a.id, attDir);
        files.push(`- .xenon/attachments/${basename(out || name)} (${a.mime_type ?? "unknown type"})`);
      } catch (e) { unavailable.push(`${name} (${errorCode(e)})`); }
    }
    const pages = new Map<string, { project?: string; title?: string }>();
    for (const l of v.page_links ?? []) if (l.page_id) pages.set(String(l.page_id), { title: l.page_title });
    const urls = /\/([^/\s"'<>?#]+)\/projects\/([0-9a-f-]{36})\/pages\/([0-9a-f-]{36})/gi;
    for (const [, ws, project, id] of String(v.body_html ?? t.body_html ?? "").matchAll(urls))
      if (ws === this.cfg.plane.workspace && !pages.has(id)) pages.set(id, { project });
    let fetched = 0;
    for (const [id, { project, title }] of pages) {
      if (!/^[\w-]+$/.test(id)) { skipped.push(`page ${title ?? id}: unsafe page id`); continue; }
      if (fetched >= MAX_PAGES) { skipped.push(`page ${title ?? id}: over the ${MAX_PAGES}-page cap`); continue; }
      fetched++;
      try {
        const pg = await this.plane.page(id, project);
        writeFileSync(join(pageDir, `${id}.html`), String(pg.body_html ?? ""));
        files.push(`- .xenon/pages/${id}.html (page "${title ?? pg.name ?? id}")`);
      } catch (e) { unavailable.push(`page ${title ?? id} (${errorCode(e)})`); }
    }
    if (!files.length && !skipped.length && !unavailable.length) return "";
    return ["Ticket materials (files in your working directory; read them before drafting):", ...files,
      ...(skipped.length ? ["Skipped:", ...skipped.map((s) => `- ${s}`)] : []),
      ...(unavailable.length ? ["Unavailable (raise these as open points):", ...unavailable.map((s) => `- ${s}`)] : [])].join("\n");
  }

  private async runAgent(t: any, p: Project, cwd: string, materials = ""): Promise<DraftResult> {
    const prompt = `Ticket ${t.ref} (it is the ticket to work on, not the repo's own AGENTS.md project).
Repo: ${p.giteaRepo} (${p.stack}), base branch ${p.baseBranch}.
Title: ${t.title}
Description:
${t.body_html || "(none)"}${materials && `\n\n${materials}`}`;
    let out: unknown, usageLimited = false;
    let eventReset: string | undefined, assistantReset: string | undefined;
    try {
      for await (const m of this.queryFn({ prompt, options: {
        cwd, systemPrompt: SYSTEM, tools: DRAFT_TOOLS, allowedTools: DRAFT_TOOLS, permissionMode: "dontAsk", maxTurns: 30,
        settingSources: [], env: draftEnv(process.env, this.env), outputFormat: { type: "json_schema", schema: SCHEMA } } })) {
        if (m.type === "rate_limit_event" && m.rate_limit_info?.status === "rejected") {
          usageLimited = true;
          eventReset = rateLimitEventReset(m.rate_limit_info.resetsAt) ?? eventReset;
        } else if (m.type === "assistant" && m.error === "rate_limit") {
          usageLimited = true;
          if (Array.isArray(m.message?.content)) {
            for (const block of m.message.content) {
              if (block?.type === "text") assistantReset ??= assistantRateLimitReset(block.text);
            }
          }
        } else if (m.type === "result") {
          if (m.subtype !== "success" || !m.structured_output) throw new Error(`draft agent failed: ${m.subtype}`);
          out = m.structured_output;
        }
      }
      if (!out) throw new Error("draft agent returned no result");
      return out as DraftResult;
    } catch (e) {
      if (usageLimited) throw new DraftUsageLimitError(eventReset ?? assistantReset);
      throw e;
    }
  }

  private save(t: any, r: DraftResult, blockKind: string | null = null) {
    if (r.kind === "prompt" && !r.prompt.trim()) r.kind = "needs_info";
    const now = new Date().toISOString();
    this.db.prepare(`INSERT OR REPLACE INTO drafts (ref, kind, model, confidence, open_questions, files_looked_at, prompt,
      plane_comment, ticket_updated_at, created_at, block_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(t.ref, r.kind, r.model, r.confidence, JSON.stringify(r.openQuestions), JSON.stringify(r.filesLookedAt),
        r.prompt, r.planeComment, t.updated_at, now, blockKind);
    this.db.prepare("UPDATE tickets SET milestone=?, changed_since_draft=0 WHERE ref = ?")
      .run(r.kind === "prompt" ? "prompt_ready" : "needs_info", t.ref);
    this.bus.emit({ type: "draft.ready", ref: t.ref, kind: r.kind });
  }
}
