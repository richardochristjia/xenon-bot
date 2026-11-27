import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { Config, Env, Project } from "./config.ts";
import type { DB } from "./db.ts";
import type { EventBus } from "./events.ts";
import { audit } from "./audit.ts";
import { ensureWorktree } from "./worktree.ts";

export interface DraftResult {
  kind: "prompt" | "needs_info"; skill: "forge" | "diagnose-bug"; model: "sonnet" | "opus";
  confidence: "low" | "medium" | "high"; openQuestions: string[]; filesLookedAt: string[];
  prompt: string; planeComment: string;
}
/** Seam over the Agent SDK `query`: tests inject a fake. */
export type QueryFn = (p: { prompt: string; options: Record<string, unknown> }) => AsyncIterable<any>;

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["kind", "skill", "model", "confidence", "openQuestions", "filesLookedAt", "prompt", "planeComment"],
  properties: {
    kind: { enum: ["prompt", "needs_info"] }, skill: { enum: ["forge", "diagnose-bug"] }, model: { enum: ["sonnet", "opus"] },
    confidence: { enum: ["low", "medium", "high"] },
    openQuestions: { type: "array", items: { type: "string" } }, filesLookedAt: { type: "array", items: { type: "string" } },
    prompt: { type: "string" }, planeComment: { type: "string" },
  },
};

const SYSTEM = `You are Xenon, a read-only drafting agent. Read the ticket and the repository in your working directory, answering from code only, and return either a prompt for a coding agent (kind "prompt") or the questions blocking one (kind "needs_info", with a planeComment to post on the ticket). Choose skill "diagnose-bug" for bugs and "forge" otherwise. A title-only ticket with no description leans needs_info.`;

export const DRAFT_TOOLS = ["Read", "Grep", "Glob"];

/** Only these reach the draft agent; ANTHROPIC_API_KEY is never among them (billing rule). */
export function draftEnv(src: NodeJS.ProcessEnv, env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "USER", "SHELL", "LANG"]) if (src[k]) out[k] = src[k]!;
  if (env.claudeOauthToken) out.CLAUDE_CODE_OAUTH_TOKEN = env.claudeOauthToken;
  return out;
}

export class Draft {
  constructor(private db: DB, private cfg: Config, private env: Env, private bus: EventBus,
    private queryFn: QueryFn = sdkQuery as unknown as QueryFn, private ensureWt = ensureWorktree) {}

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
      if ("block" in rule) return this.save(t, { kind: "needs_info", skill: "forge", model: "sonnet", confidence: "high",
        openQuestions: [], filesLookedAt: [], prompt: "", planeComment: rule.block.comment }, rule.block.kind);
      const wt = await this.ensureWt(this.cfg, rule.project, ref);
      this.save(t, await this.runAgent(t, rule.project, wt));
    } catch (e) {
      // back to new so the owner can retry; the error shows as a toast
      this.db.prepare("UPDATE tickets SET milestone='new' WHERE ref = ?").run(ref);
      this.bus.emit({ type: "draft.failed", ref, message: (e as Error).message });
      throw e;
    }
  }

  private async runAgent(t: any, p: Project, cwd: string): Promise<DraftResult> {
    const prompt = `Ticket ${t.ref} (read it with \`plane issues view ${t.ref}\` only if you need more; it is the ticket to work on, not the repo's own AGENTS.md project).
Repo: ${p.giteaRepo} (${p.stack}), base branch ${p.baseBranch}.
Title: ${t.title}
Description:
${t.body_html || "(none)"}`;
    let out: unknown;
    for await (const m of this.queryFn({ prompt, options: {
      cwd, systemPrompt: SYSTEM, tools: DRAFT_TOOLS, allowedTools: DRAFT_TOOLS, permissionMode: "dontAsk", maxTurns: 30,
      settingSources: [], env: draftEnv(process.env, this.env), outputFormat: { type: "json_schema", schema: SCHEMA } } })) {
      if (m.type === "result") {
        if (m.subtype !== "success" || !m.structured_output) throw new Error(`draft agent failed: ${m.subtype}`);
        out = m.structured_output;
      }
    }
    if (!out) throw new Error("draft agent returned no result");
    return out as DraftResult;
  }

  private save(t: any, r: DraftResult, blockKind: string | null = null) {
    if (/^\[bug\]/i.test(t.title)) r.skill = "diagnose-bug";
    if (r.kind === "prompt" && !r.prompt.trim()) r.kind = "needs_info";
    const now = new Date().toISOString();
    this.db.prepare(`INSERT OR REPLACE INTO drafts (ref, kind, skill, model, confidence, open_questions, files_looked_at, prompt,
      plane_comment, ticket_updated_at, created_at, block_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(t.ref, r.kind, r.skill, r.model, r.confidence, JSON.stringify(r.openQuestions), JSON.stringify(r.filesLookedAt),
        r.prompt, r.planeComment, t.updated_at, now, blockKind);
    this.db.prepare("UPDATE tickets SET milestone=?, changed_since_draft=0 WHERE ref = ?")
      .run(r.kind === "prompt" ? "prompt_ready" : "needs_info", t.ref);
    this.bus.emit({ type: "draft.ready", ref: t.ref, kind: r.kind });
  }
}
