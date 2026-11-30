# Context pack

BASE: de8f765 (tip of `draft-no-questions`; HEAD is `main` def874a, see note)
CHANGED: 5 files (excluding `.plans/`), +27/-16 (src, tests, `.agents/RECORD.md`)

Note: branch `draft-no-questions` has no commits; the work is on `main` (533cbc0, def874a), so this pack diffs `de8f765...main`.

## What this change does
`openQuestions` leaves the draft schema, `DraftResult`, ticket page and fixture. The prompt says not to ask questions and to name unavailable materials in the brief. The `open_questions` column stays; `save()` writes `'[]'`.

## Files
- `src/server/draft.ts` — draft agent. `SCHEMA` (:27), `SYSTEM` prompt (:38), label-rule block in `draft()` (:94), `materials()` texts (:118, :152), `save()` (:193)
- `src/app/tickets/[ref]/page.tsx` — ticket page; `Detail.draft` type (:14), `questions` parse (:90), "Open question" callout removed
- `src/server/fixture.ts` — dev/test fixture API; sample draft now `open_questions: "[]"` (:163)
- `tests/draft.test.ts` — draft tests; new "asks no questions" test (:76), materials tests (:300-309)
- `.agents/RECORD.md` — one new `(draft)` entry at the end (:85)

## API contracts
- Draft agent output: `SCHEMA` `src/server/draft.ts:27`, typed by `DraftResult` (:10).
- Ticket detail JSON consumed by the page: `Detail` in `src/app/tickets/[ref]/page.tsx:13`; fixture shape at `src/server/fixture.ts:161`. The server still returns the `open_questions` column (`src/server/db.ts:14`), the page ignores it.

## Test entry points
- `tests/draft.test.ts` — `npx vitest run tests/draft.test.ts`
- Full gate: `npm test`, `npm run lint` (tsc), `npm run build`. Run `pkill -f "loader.mjs server.ts"` first (stale dev server breaks `npm test`).

## Acceptance criteria
1. The draft output schema has no `openQuestions` in `properties` or `required`. Check: test on `outputFormat.schema`.
2. The draft system prompt contains no "open point" wording and tells the agent not to ask questions, and still does not name a skill or slash command. Check: test on `options.systemPrompt`.
3. Unavailable ticket materials appear in the agent prompt as statements asking the brief to say so, with no "open point" wording, for both a page failure and a whole-view failure. Check: tests at `tests/draft.test.ts:290-300`.
4. A label-rule block still saves `needs_info` with its comment and `open_questions` = `"[]"`. Check: test on the saved row.
5. The ticket page renders no open-questions callout for any draft, including an old row with a non-empty `open_questions`. Check: `npm run lint` (type check) passes with the field removed from `Detail`, and grep shows no `open_questions` read in `src/app`.
6. `npm test`, `npm run lint` and `npm run build` pass.
7. manual: draft a real ticket in the running app, approve it, and confirm the `/forge` brief prefilled in the session terminal has no questions or open-points section.

## Do not re-derive
- Prompt must not name any skill or slash command (`tests/draft.test.ts:73-74`), so `SYSTEM` says "do not ask questions" without naming forge. The phrase "read them before drafting, cite their paths" must stay (`tests/draft.test.ts:272`).
- `needs_info` is still for blocked tickets only (no label, several labels, title only).
- Old rows with non-empty `open_questions` are no longer read; no migration. Remaining mentions: `db.ts:14`, `draft.ts:193`, `fixture.ts:163`.

## Diff
```diff
diff --git a/.agents/RECORD.md b/.agents/RECORD.md
index bb19381..6271c9f 100644
--- a/.agents/RECORD.md
+++ b/.agents/RECORD.md
@@ -82,3 +82,4 @@ Entries are added or amended **only with human approval**.
 - (home) The Agents Home peek previews agent output without sending input to the session.
 - (draft) Drafting downloads a ticket's Plane attachments, linked pages and Plane page URLs found in its description into an untracked folder in the ticket's worktree, where the draft agent and the session both read them.
 - (draft) Ticket attachments and pages are fetched only when drafting, never on Sync.
+- (draft) The draft agent never asks questions, and clarifying questions are left to `/forge` in the session.
diff --git a/src/app/tickets/[ref]/page.tsx b/src/app/tickets/[ref]/page.tsx
index cb7ddb6..c692388 100644
--- a/src/app/tickets/[ref]/page.tsx
+++ b/src/app/tickets/[ref]/page.tsx
@@ -11,7 +11,7 @@ import { ago, json, liveSession, ticketOf, useMarkTicketSeen, useViewer, useXeno
 
 interface Detail {
   ticket: { title: string; state?: string; priority: string; labels: string; assignees: string; body_html?: string; url?: string; updated_at?: string };
-  draft: { kind: string; model: string; confidence: string; open_questions: string; files_looked_at: string; prompt: string; plane_comment: string; block_kind?: string; created_at: string } | null;
+  draft: { kind: string; model: string; confidence: string; files_looked_at: string; prompt: string; plane_comment: string; block_kind?: string; created_at: string } | null;
   blockReason: string | null;
 }
 const CONF = { low: 1, medium: 2, high: 3 } as const;
@@ -87,7 +87,7 @@ export default function TicketPage() {
   if (!d || !t) return <><PageHeader title={ref} actions={false} /><main className="page"><Skeleton h={24} w="60%" /><Skeleton h={200} /></main></>;
 
   const labels = json<string[]>(d.ticket.labels, []), assignees = json<any[]>(d.ticket.assignees, []);
-  const dr = d.draft, questions = json<string[]>(dr?.open_questions, []), files = json<string[]>(dr?.files_looked_at, []);
+  const dr = d.draft, files = json<string[]>(dr?.files_looked_at, []);
   const project = projectOf(t, reg), proj = state.projects.find((p) => p.planeLabel === project);
   const free = SLOT_AGENTS.find((_, i) => i + 1 <= state.capacity.max && !liveSession(state, i + 1));
   const prio = t.priority;
@@ -169,7 +169,6 @@ export default function TicketPage() {
                 <>
                   <dl className="kv"><dt>Model</dt><dd className="mono">{dr.model}</dd>
                     <dt>Confidence</dt><dd><span className="conf" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= (CONF[dr.confidence as keyof typeof CONF] ?? 1) ? "on" : ""} />)}</span> {dr.confidence}</dd></dl>
-                  {questions.length > 0 && <div className="callout"><b>Open question · {questions.length}</b>{questions.map((q) => <p key={q}>{q}</p>)}</div>}
                   {files.length > 0 && <><b>Files looked at · {files.length}</b><ul className="mono files">{files.map((f) => <li key={f}>{f}</li>)}</ul></>}
                 </>
               )}
diff --git a/src/server/draft.ts b/src/server/draft.ts
index 864d4c4..854a4f9 100644
--- a/src/server/draft.ts
+++ b/src/server/draft.ts
@@ -9,7 +9,7 @@ import { ensureWorktree } from "./worktree.ts";
 
 export interface DraftResult {
   kind: "prompt" | "needs_info"; model: "sonnet" | "opus";
-  confidence: "low" | "medium" | "high"; openQuestions: string[]; filesLookedAt: string[];
+  confidence: "low" | "medium" | "high"; filesLookedAt: string[];
   prompt: string; planeComment: string;
 }
 /** The part of `Plane` the draft step uses to fetch ticket materials: tests inject a fake. */
@@ -26,16 +26,16 @@ export type QueryFn = (p: { prompt: string; options: Record<string, unknown> })
 
 const SCHEMA = {
   type: "object", additionalProperties: false,
-  required: ["kind", "model", "confidence", "openQuestions", "filesLookedAt", "prompt", "planeComment"],
+  required: ["kind", "model", "confidence", "filesLookedAt", "prompt", "planeComment"],
   properties: {
     kind: { enum: ["prompt", "needs_info"] }, model: { enum: ["sonnet", "opus"] },
     confidence: { enum: ["low", "medium", "high"] },
-    openQuestions: { type: "array", items: { type: "string" } }, filesLookedAt: { type: "array", items: { type: "string" } },
+    filesLookedAt: { type: "array", items: { type: "string" } },
     prompt: { type: "string" }, planeComment: { type: "string" },
   },
 };
 
-const SYSTEM = `You are Xenon, a read-only drafting agent. Read the ticket and the repository in your working directory, answering from code only, and return either a brief (kind "prompt") or the questions blocking one (kind "needs_info", with a planeComment to post on the ticket). The brief is plain text of about 150 words for a developer who will plan the work next. Do not name any skill or slash command. Cover, in order: the goal in the ticket's own terms; the relevant code as file:line with why each place matters; what the code already does versus what the ticket asks for; open points. A title-only ticket with no description leans needs_info. When the prompt lists ticket materials, read them before drafting, cite their paths in the brief, and raise any unavailable ones as open points.`;
+const SYSTEM = `You are Xenon, a read-only drafting agent. Read the ticket and the repository in your working directory, answering from code only, and return either a brief (kind "prompt") or, when the ticket is blocked, kind "needs_info" with a planeComment to post on the ticket. The brief is plain text of about 150 words for a developer who will plan the work next. Do not name any skill or slash command. Do not ask questions: the developer settles them in the next step, so state what the code shows and what the ticket leaves unsaid as plain facts. Cover, in order: the goal in the ticket's own terms; the relevant code as file:line with why each place matters; what the code already does versus what the ticket asks for. A title-only ticket with no description leans needs_info. When the prompt lists ticket materials, read them before drafting, cite their paths in the brief, and name any unavailable ones in the brief.`;
 
 export const DRAFT_TOOLS = ["Read", "Grep", "Glob"];
 
@@ -94,7 +94,7 @@ export class Draft {
     try {
       const rule = this.labelRule(JSON.parse(t.labels));
       if ("block" in rule) return this.save(t, { kind: "needs_info", model: "sonnet", confidence: "high",
-        openQuestions: [], filesLookedAt: [], prompt: "", planeComment: rule.block.comment }, rule.block.kind);
+        filesLookedAt: [], prompt: "", planeComment: rule.block.comment }, rule.block.kind);
       const wt = await this.ensureWt(this.cfg, rule.project, ref);
       this.save(t, await this.runAgent(t, rule.project, wt, await this.materials(t, wt)));
     } catch (e) {
@@ -115,7 +115,7 @@ export class Draft {
     writeFileSync(join(root, ".gitignore"), "*\n");
     let v: any;
     try { v = await this.plane.view(t.ref); } catch {
-      return "Ticket materials: could not be loaded from Plane. Raise this as an open point.";
+      return "Ticket materials: could not be loaded from Plane. Say so in the brief.";
     }
     const files: string[] = [], skipped: string[] = [], unavailable: string[] = [];
     let count = 0, bytes = 0;
@@ -149,7 +149,7 @@ export class Draft {
     if (!files.length && !skipped.length && !unavailable.length) return "";
     return ["Ticket materials (files in your working directory; read them before drafting):", ...files,
       ...(skipped.length ? ["Skipped:", ...skipped.map((s) => `- ${s}`)] : []),
-      ...(unavailable.length ? ["Unavailable (raise these as open points):", ...unavailable.map((s) => `- ${s}`)] : [])].join("\n");
+      ...(unavailable.length ? ["Unavailable (say so in the brief):", ...unavailable.map((s) => `- ${s}`)] : [])].join("\n");
   }
 
   private async runAgent(t: any, p: Project, cwd: string, materials = ""): Promise<DraftResult> {
@@ -191,8 +191,8 @@ ${t.body_html || "(none)"}${materials && `\n\n${materials}`}`;
     if (r.kind === "prompt" && !r.prompt.trim()) r.kind = "needs_info";
     const now = new Date().toISOString();
     this.db.prepare(`INSERT OR REPLACE INTO drafts (ref, kind, model, confidence, open_questions, files_looked_at, prompt,
-      plane_comment, ticket_updated_at, created_at, block_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
-      .run(t.ref, r.kind, r.model, r.confidence, JSON.stringify(r.openQuestions), JSON.stringify(r.filesLookedAt),
+      plane_comment, ticket_updated_at, created_at, block_kind) VALUES (?,?,?,?,'[]',?,?,?,?,?,?)`)
+      .run(t.ref, r.kind, r.model, r.confidence, JSON.stringify(r.filesLookedAt),
         r.prompt, r.planeComment, t.updated_at, now, blockKind);
     this.db.prepare("UPDATE tickets SET milestone=?, changed_since_draft=0 WHERE ref = ?")
       .run(r.kind === "prompt" ? "prompt_ready" : "needs_info", t.ref);
diff --git a/src/server/fixture.ts b/src/server/fixture.ts
index b293cfa..3d73426 100644
--- a/src/server/fixture.ts
+++ b/src/server/fixture.ts
@@ -160,7 +160,7 @@ export function fixtureApi(f: Fixture, method: string, path: string): Res | null
         url: "https://plane.example.test/frontendwo/" + item.ref, updated_at: item.updatedAt, first_seen_at: item.updatedAt, milestone: item.milestone },
       draft: item.milestone === "new" || item.milestone === "drafting" ? null : {
         ref: item.ref, kind: needs ? "needs_info" : "prompt", model: "sonnet", confidence: "high",
-        open_questions: JSON.stringify(["Should same-day leave stay valid for full days, or only half days?"]), files_looked_at: JSON.stringify(["src/pages/leave/LeaveForm.tsx", "src/components/DateRange.tsx"]),
+        open_questions: "[]", files_looked_at: JSON.stringify(["src/pages/leave/LeaveForm.tsx", "src/components/DateRange.tsx"]),
         prompt: needs ? "" : "Repo: klip-frontend. Base branch: development.\n1. Add a cross-field rule: endDate >= startDate.\n2. Keep half-day logic unchanged.\n3. Run tests and lint before opening the PR.",
         plane_comment: needs ? "Could you add steps to reproduce and the expected behaviour?" : "", block_kind: item.labels.length ? "unclear" : "no_label", created_at: item.updatedAt },
       session: sess && { id: sess.id, status: sess.status, slot: sess.slot }, blockReason: st.planeCheck.missingLabels.length ? "label missing in Plane" : null,
diff --git a/tests/draft.test.ts b/tests/draft.test.ts
index a4cd95d..e0b55fe 100644
--- a/tests/draft.test.ts
+++ b/tests/draft.test.ts
@@ -15,7 +15,7 @@ import { Writeback } from "../src/server/writeback.ts";
 
 const cfg = () => validateConfig(JSON.parse(readFileSync("xenon.config.example.json", "utf8")));
 const result = (o: Partial<DraftResult> = {}): DraftResult => ({ kind: "prompt", model: "sonnet", confidence: "high",
-  openQuestions: [], filesLookedAt: ["a.ts"], prompt: "do FRONTENDWO-1", planeComment: "", ...o });
+  filesLookedAt: ["a.ts"], prompt: "do FRONTENDWO-1", planeComment: "", ...o });
 
 function setup(labels: string[], title = "Fix it", out: Partial<DraftResult> = {}, plane?: PlaneMaterials, wt = "/wt") {
   const c = cfg(), db = openDb(":memory:"), bus = new EventBus(), calls: any[] = [], events: XenonEvent[] = [];
@@ -40,7 +40,7 @@ describe("label rule (AC3)", () => {
     const { db, draft, calls, notes } = setup([]);
     await draft.draft("FRONTENDWO-1");
     expect(calls).toHaveLength(0);
-    expect(row(db)).toMatchObject({ kind: "needs_info", block_kind: "no_label" });
+    expect(row(db)).toMatchObject({ kind: "needs_info", block_kind: "no_label", open_questions: "[]" });
     expect(row(db).plane_comment).toMatch(/^Add one of: NHCS_ESS_MSS/);
     expect(milestone(db)).toBe("needs_info");
     expect(notes.list()).toEqual([]);
@@ -73,6 +73,16 @@ describe("draft agent", () => {
     expect(o.systemPrompt).toMatch(/Do not name any skill or slash command/);
     expect(o.systemPrompt).not.toMatch(/diagnose-bug|\/forge/);
   });
+  it("asks no questions: no openQuestions in the schema, no open points in the prompt", async () => {
+    const { db, draft, calls } = setup(["klip-frontend"], "[Bug] broken");
+    await draft.draft("FRONTENDWO-1");
+    const o = calls[0].options;
+    expect(o.outputFormat.schema.properties).not.toHaveProperty("openQuestions");
+    expect(o.outputFormat.schema.required).not.toContain("openQuestions");
+    expect(o.systemPrompt).not.toMatch(/open point/i);
+    expect(o.systemPrompt).toMatch(/Do not ask questions/);
+    expect(row(db).open_questions).toBe("[]");
+  });
   it("empty prompt becomes needs_info without an error notification", async () => {
     const { db, draft, notes } = setup(["klip-frontend"], "x", { prompt: "  " });
     await draft.draft("FRONTENDWO-1");
@@ -290,12 +300,13 @@ describe("ticket materials", () => {
   it("5: a page not_found still saves the draft and is listed unavailable (AC8)", async () => {
     const r = await materialsRun({ page_links: [{ page_id: P1, page_title: "Gone" }] }, { [P1]: new PlaneError("not_found", "no page") });
     expect(milestone(r.db)).toBe("prompt_ready");
-    expect(r.prompt).toMatch(/Unavailable \(raise these as open points\):\n- page Gone \(not_found\)/);
+    expect(r.prompt).toMatch(/Unavailable \(say so in the brief\):\n- page Gone \(not_found\)/);
   });
   it("6: a view failure still saves the draft and says materials are unavailable (AC8)", async () => {
     const r = await materialsRun(new PlaneError("exec", "boom"));
     expect(milestone(r.db)).toBe("prompt_ready");
     expect(r.prompt).toMatch(/Ticket materials: could not be loaded from Plane/);
+    expect(r.prompt).not.toMatch(/open point/i);
   });
   it("7: applies the file, size and page caps and lists the rest as skipped (AC9)", async () => {
     const assets = [asset(0, 25 * 1024 * 1024), ...Array.from({ length: 12 }, (_, i) => asset(i + 1))];
```

## Orchestrator note (supersedes the branch-range caveat above)
The two build commits (533cbc0, def874a) have been moved onto `draft-no-questions` and local `main` reset to de8f765 (= origin/main). Use `git diff main...draft-no-questions`; it is the same change.
