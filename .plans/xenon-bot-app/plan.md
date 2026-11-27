# xenon-bot: Plane tickets to agent pull requests, with a human at two gates

Tier L. Phases 2–7 of the approved plan; phase 0 (CLAUDE.md sync rule) and phase 1 (plane-cli fields, merged as ITPayroll/plane-cli PR #1) are done. Repo: `~/Development/CLI/xenon-bot` → `github.com/richardochristjia/xenon-bot` (private), base `main`.

## Problem

The owner (one developer) starts every coding agent by hand: picks the repo, writes the forge prompt, watches a terminal. With five company repos and tickets in Plane, that's slow, and it's hard to see which agent is waiting on them. There is no tool that pulls Plane tickets, proposes a prompt, runs the agent in an isolated worktree, and shows every session's status in one place.

## Solution

A single-user web app, hosted on a company server behind the company's HTTPS reverse proxy on a domain, opened in a browser.

- **Queue.** Plane project **Frontend Work** (`FRONTENDWO`, workspace `it-payroll-2026`). Each open ticket carries one label naming a registered repo. **Sync** (manual; optional auto-sync, off by default) reads tickets through the `plane` CLI.
- **Draft.** On the owner's click ("Draft prompt"), **Xenon**, a read-only Agent SDK agent, reads the ticket and the repo in the ticket's fresh worktree and returns either a prompt card (skill, model, confidence, open questions, files looked at, prompt) or **Needs info** with a drafted Plane comment.
- **Gate 1.** The owner edits and approves the prompt. The worker syncs the worktree to the latest `origin/development` and starts the real `claude` CLI in a pty (one of up to five slot agents, cap 2 by default). The browser shows it as a terminal (xterm.js) the owner types into.
- **Gate 2.** forge plans in the terminal; the owner approves its plan. approve-plan/ship-plan build and open a Gitea PR into `development`.
- **Status** comes from Claude Code hooks passed per session with `--settings`. **Milestones** come from detectors (table below). **Plane write-back** (state + comments) only after Gate 1.
- **Login** with a Plane API token checked against Plane's current-user endpoint; only the configured owner gets in. Agents run on the owner's Claude subscription (`CLAUDE_CODE_OAUTH_TOKEN`), never an API key.
- **UI** follows `docs/design/HANDOFF.md` and `docs/design/design-reference/*.dc.html`, with the deltas listed under Design deltas.

Registered projects (config file, editable in Settings):

| Plane label | Repo (local clone) | Gitea repo | Base |
|---|---|---|---|
| NHCS_ESS_MSS | `~/Development/KLG/NHCS_ESS_MSS` | ITPayroll/NHCS_ESS_MSS | development |
| NHCS_Frontend | `~/Development/KLG/NHCS_Frontend` | ITPayroll/NHCS_Frontend | development |
| Athenix_Frontend | `~/Development/KLG/Athenix_Frontend` | ITPayroll/Athenix_Frontend | development |
| klip-frontend | `~/Development/KLG/klip-frontend` | ITPayroll/klip-frontend | development |
| HCPlus Mobile | `~/Development/Flutter/hcplus_mobile` | ITPayroll/HCMobileApps | development |

(On the server, repo paths come from config; these are the laptop defaults for the example config.)

## Phases

1. **Scaffold and core.** Next.js 16 app with a custom Node server (one process, one port), config + `.env`, SQLite via `node:sqlite`, Plane-token login and session cookie, bind guard, audit log, event bus + `/ws/events`, fixture mode.
2. **Plane sync and queue model.** Sync through `plane` (`issues list --all`, `labels list`, `projects members`), milestone `new`, default sort, Plane check, auto-sync toggle.
3. **Draft agent and Gate 1 / Needs info.** Worktree creation, Agent SDK draft with structured output, Needs info rules, prompt autosave, Post comment, Skip.
4. **Sessions.** Approve → Plane write-back → sync 1 → `.agents/workflow.json` → pty runner (`claude` with hooks) → `/ws/terminal/:id` with scrollback replay → slot assignment, cap and queue → hook endpoint → status chip → quick reply → restart/resume.
5. **Milestones, Lavish, PRs, notifications.** Plan-ready / shipping detectors, Lavish URL detection + Playwright thumbnail, Gitea PR tracking + base check + Retarget, merge → Done, write-back log + retry, notifications.
6. **UI.** Every screen and state in the handoff (Agents, Queue, Ticket Gate 1, Ticket Needs info, Session, Settings, States S1–S10, Avatar component), plus Login and the audit log view.
7. **Server readiness.** `xenon doctor` command, `README.md` server setup, example reverse-proxy and service files.

## Milestones and triggers

| Milestone | Entered when | Plane write-back |
|---|---|---|
| new | Sync finds an open ticket (Plane state Backlog, Todo or In Progress) not yet drafted | none |
| drafting | Owner presses Draft prompt or Redraft | none |
| needs_info | Draft returns needs_info, **or** the ticket has 0 or 2+ registered labels (checked before any SDK call; 2+ drafts a "split per repo" comment) | the comment, only on Post to Plane |
| prompt_ready | Draft returns a prompt (Gate 1) | none |
| planning | Owner approves; session started (or queued: `queuePosition` set, still prompt_ready-looking "Queued · position n") | state → In Progress; comment "xenon: started on branch prefix `xenon/{ref}/`" |
| plan_ready | A file `<worktree>/.lavish/*.html` containing "Acceptance Criteria" exists **and** the session's last hook event is Stop (Gate 2) | none |
| shipping | `<worktree>/.plans/*/plan.md` exists | none |
| pr_open | Gitea has an open PR whose head ref starts with `xenon/{ref}/` | comment with the PR link |
| done | That PR is merged (checked on Sync), or owner closes the ticket in the app | state → Done |
| failed | The pty exits before a PR exists, or owner marks failed | none |

A ticket whose Plane state becomes Done or Cancelled is archived in the app; its session is left alone. A ticket edited in Plane after its draft (`updated_at` newer than the draft's) shows "Changed since draft"; it is never redrafted automatically.

## Acceptance criteria

Automated (run checks them; vitest unless noted):

1. Sync with a stubbed `plane` binary orders tickets: waiting on you, running, then urgent → high → medium → low → none, ties by newest `updated_at`.
2. Sync never starts the draft agent; Draft prompt does. A ticket edited after its draft gets `changedSinceDraft: true` and no automatic SDK call.
3. A ticket with 0 or 2+ registered labels lands in needs_info without an SDK call; with 2+ the drafted comment asks for one ticket per repo.
4. A title starting `[Bug]` yields skill `diagnose-bug` even if the model returned `forge`.
5. The draft agent's SDK call has `allowedTools` exactly `["Read","Grep","Glob"]`, `cwd` = the ticket worktree, and an env without `ANTHROPIC_API_KEY`.
6. Approve: (a) runs `git fetch origin development` and moves the clean, commit-free worktree to `origin/development`'s tip (temp repo with a fake remote that gained a commit after the draft); (b) refuses, with a reason on the ticket, when the worktree has changes or commits; (c) writes `<worktree>/.agents/workflow.json` with `baseBranch: "origin/development"` and `branchPrefix: "xenon/{ref}/"`, invisible to `git status` via the shared `info/exclude`; (d) never touches the main checkout or its local `development`.
7. No Plane write happens before Gate 1 approval (stub `plane` records invocations).
8. An approval beyond `maxConcurrent` (default 2) is queued with a position and starts when a running session ends.
9. The pty is started with `--session-id <uuid>`, `--settings <file>` containing hooks for UserPromptSubmit, PreToolUse, PostToolUse, Notification, Stop and SessionEnd, `--model <draft model>`, and `/forge …` or `/diagnose-bug …` as the first prompt; its env is exactly the allowlist (a test secret on the worker and `ANTHROPIC_API_KEY` are absent).
10. Recorded hook payloads move status: UserPromptSubmit → working; PreToolUse(Bash, command "bun test") → working · `Bash: bun test`; Stop → waiting_on_you; Notification → waiting_on_you; SessionEnd → ended. The hook endpoint rejects a wrong per-session token.
11. `/ws/terminal/:id` replays the scrollback buffer on connect and forwards input and `resize`.
12. Quick reply `POST /api/sessions/:id/input {data:"y\n"}` writes exactly `y\n` to that pty.
13. Each detector fires on its signal in a fixture worktree: plan page + Stop → plan_ready; plan page without "Acceptance Criteria" + Stop → stays planning with status waiting_on_you; `.plans/x/plan.md` → shipping; stubbed Gitea PR → pr_open; merged PR on Sync → done.
14. A PR found with base other than `development` sets `wrongBase`; Retarget sends `PATCH /repos/{owner}/{repo}/pulls/{n}` with `{"base":"development"}` (stubbed Gitea).
15. A failing Plane write is logged with `ok:false`, retried once automatically, then offers Retry; the session keeps running.
16. A Lavish session URL in pty output produces a `review.opened` event, a thumbnail PNG (Playwright, stubbed in unit tests), and an "Open review" URL rewritten to `config.lavish.publicUrl`.
17. Every page, `/api/*` route and WebSocket without a valid session cookie gets 401 (API/WS) or a redirect to `/login` (pages); `/login`, `/auth/login` and `/internal/hooks/*` (token-guarded) are the only exceptions.
18. Login with a Plane token whose `/api/v1/users/me/` id equals `config.owner.planeUserId` sets an `HttpOnly; Secure; SameSite=Lax` cookie valid 7 days; another user's valid token or an invalid token is refused; the token is not persisted (grep the DB and logs in the test). The 6th failed attempt within 60 s from one IP is refused without calling Plane.
19. Starting with `host` not loopback and no owner configured exits non-zero with an error naming the missing login config.
20. Logins, approvals, Plane writes, Gitea calls and session start/stop each add an audit row with actor and time.
21. Auto-sync is off by default; when on, it syncs on its interval and never drafts.
22. A session reaching waiting_on_you creates one notification; unread count matches; Mark all read clears it.
23. Plane check reports labels missing from Frontend Work and members of Frontend Work outside `config.allowedPlaneUserIds`; while a foreign member exists, Draft prompt is disabled with the reason.
24. Fixture mode (`XENON_FIXTURE=1`) serves the handoff sample data and a toggle reaches every state S1–S10 without Plane, Gitea or Claude.
25. Playwright e2e against fixture mode: Agents, Queue, Ticket Gate 1, Needs info, Session, Settings and Login render with the handoff copy; keyboard shortcuts S, n, j/k, ⌘1–⌘5 work; axe finds no contrast or label violations.
26. `npm run lint` (tsc --noEmit), `npm test` (vitest) and `npm run e2e` pass.
27. `xenon doctor` (run against stubs) reports each prerequisite OK/FAIL with a fix hint.

Manual (real Plane, Gitea, Claude; human steps):

- manual: Create the 5 labels in Frontend Work (web UI) and one test ticket labelled `klip-frontend`. Sync. It appears with priority; Plane check shows no missing labels.
- manual: Draft prompt. Skill is forge (or diagnose-bug for a `[Bug]` title); prompt mentions `FRONTENDWO-<n>`.
- manual: Approve. Plane ticket → In Progress with a comment. The page terminal shows claude running forge; typing answers its questions.
- manual: When forge shows its plan, the card shows Gate 2, "Review waiting" and a thumbnail; Open review opens `lavish.<domain>` in a new tab behind the login.
- manual: Approve the plan. Card → Shipping → PR open. The Gitea PR targets `development`, its branch contains the latest `origin/development` at push time, and the PR link is commented on the ticket.
- manual: Reload the browser mid-session: the terminal reattaches with history.
- manual: Merge the PR, Sync: ticket → Done in the app and in Plane.
- manual: On the server, `xenon doctor` is all OK; the domain over HTTPS shows Login; the owner's Plane token gets in, a teammate's is refused; a session's usage shows on the Claude plan and the Console shows no API usage.
- manual: After phase 0, a plain `claude` session in klip-frontend asked to start a fix branch fetches and branches from `origin/development` and names `development` as PR target.

## Dialectical Outcomes (Why)

- **Web dashboard, not a TUI or chat bot** (Q1 B, Q2 A): the dashboard is the inbox; the owner's time is the bottleneck, so "waiting on you" must be visible at a glance.
- **Two gates** (Q3 A): prompt approval, then forge's own plan approval. Rejected: auto-run after draft.
- **Real `claude` CLI in a pty + xterm.js** (Q9 A) instead of an SDK chat UI: every CLI feature (skills, forge's Lavish loop, slash commands, pickers, background tasks) works unchanged and there is far less UI. The Agent SDK bundles the same Claude Code binary (probed: 369 MB platform package), so the SDK would change neither what is installed nor billing.
- **Agent SDK only for the read-only draft** (Q5 A): structured output, tool allowlist, no terminal needed.
- **Manual drafting** (user decision): Sync only pulls; drafting spends plan usage only on tickets the owner picks.
- **One label → one repo** (user registered 5 repos): no repo picking by the agent; 2+ labels → Needs info + split.
- **Frontend Work as the queue** (Q10 A): empty project the owner controls; no 403s; only agent-ready tickets show up. Write-back lands on that ticket.
- **Plane only through the `plane` CLI** for tickets, labels, members, comments and states (Q11 A). Exception: login verification calls `/api/v1/users/me/` directly with the token the owner pastes, because the CLI reads tokens only from a profile file and we must not write the pasted token to disk.
- **Lavish not embedded** (probe: `X-Frame-Options: DENY`, `frame-ancestors 'none'`): static Playwright thumbnail + "Open review ↗" in a new tab (Q12 A), proxied as `lavish.<domain>`.
- **Sync with development** (user rule): sessions start from freshly fetched `origin/development`; approve-plan branches from `origin/development` via per-worktree `workflow.json`; the global CLAUDE.md rule makes ship-plan merge `origin/development` before pushing and target `development`; the worker's base check + Retarget is the safety net because ship-plan's own text says "default branch" (master).
- **Server hosting, single user, no API billing** (user decisions): Plane-token login, `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` (documented for headless use, counts against the plan), `ANTHROPIC_API_KEY` stripped everywhere. Default cap 2 because Pro limits can't sustain 5 parallel forge runs.
- **Prompt-injection guard by project membership** instead of a ticket-author allowlist: the CLI output has no `created_by`, and only project members can create Frontend Work tickets. Plane check blocks drafting while Frontend Work has members outside `allowedPlaneUserIds` (default: the owner). This replaces the plan's "only tickets created by you" with an equivalent rule; same intent.
- **One process (Next.js custom server)** instead of a separate worker process: sessions live in the custom server module, which Next's HMR does not reload; one port means one auth gate for pages, API and WebSockets. Rejected: Next route handlers for sessions (no WS upgrade, reloads drop ptys).
- **`node:sqlite`** (Node 22, built in) instead of better-sqlite3: one fewer native module; node-pty is the only native dependency.

## Design deltas (plan wins over the handoff here)

- Add **Login** screen (one card: app logo, Plane API token field with show/hide, Sign in, help line "Find it in Plane → Profile settings → API tokens. The token is checked once and isn't stored.", states: checking, invalid, not allowed, rate limited, Plane unreachable) using handoff tokens. Header shows the Plane display name + Sign out.
- `maxConcurrent` default **2** (stepper 1–5); slots 3–5 render disabled at 35%.
- Settings → Claude Code card checks `CLAUDE_CODE_OAUTH_TOKEN` presence and a `claude --version` run; fix hint "run claude setup-token".
- Branch pattern shown as `xenon/{ref}/{slug}`.
- Lavish thumbnail is a Playwright screenshot.
- Settings gains an **Audit log** table (time, actor, action, target, ok) in handoff style.
- "Latest from Plane" sorts by first-seen time (CLI output has no `created_at`).
- Plane check also lists foreign Frontend Work members.
- `Out of scope: Login screens` in HANDOFF §13 no longer applies.

## Relevant Files (Where)

Create (repo root `~/Development/CLI/xenon-bot`):

- `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `.env.example`, `xenon.config.example.json`
- `server.ts`: custom server: config load, bind guard, auth middleware, Next handler, WS upgrade routing, worker start.
- `src/server/config.ts`: load + validate `xenon.config.json` and `.env`.
- `src/server/db.ts`: `node:sqlite` open + migrations.
- `src/server/auth.ts`: login, cookie sessions, rate limit, middleware.
- `src/server/audit.ts`
- `src/server/events.ts`: in-process bus + `/ws/events` fan-out.
- `src/server/plane.ts`: wrapper around the `plane` binary (execFile, `--json`, env with `PLANE_CLI_PROFILE`).
- `src/server/sync.ts`: Sync, Plane check, auto-sync timer.
- `src/server/worktree.ts`: create, sync 1, workflow.json, exclude.
- `src/server/draft.ts`: Agent SDK draft + label rules.
- `src/server/runner.ts`: `SessionRunner` interface + `HostRunner` (node-pty).
- `src/server/sessions.ts`: slots, cap/queue, scrollback, input, restart/resume, hook handling.
- `src/server/hooks.ts`: settings file generation + `/internal/hooks/:sessionId` handler.
- `src/server/detectors.ts`: milestone detectors, Lavish URL detection.
- `src/server/thumbnail.ts`: Playwright screenshot.
- `src/server/gitea.ts`: PR lookup, retarget, merge state.
- `src/server/writeback.ts`: Plane state/comment with retry log.
- `src/server/notifications.ts`
- `src/server/api.ts`: REST routes (HANDOFF §10).
- `src/server/fixture.ts`: fixture data + state toggle.
- `src/server/doctor.ts` + `bin/xenon.ts` (`xenon doctor`).
- `src/app/**`: routes `/`, `/queue`, `/tickets/[ref]`, `/sessions/[ref]`, `/settings`, `/login`.
- `src/components/**`: components from HANDOFF §7, `Avatar` ported 1:1 from `Avatar.dc.html`.
- `src/lib/domain.ts`: shared types (HANDOFF §3 + `changedSinceDraft`, `wrongBase`).
- `tests/**`: vitest unit/integration (stub `plane`, stub Gitea, temp git repos), `e2e/**` Playwright.
- `deploy/xenon.service` (systemd example), `deploy/nginx.example.conf` (app + `lavish.<domain>`, WS upgrade).
- `README.md`: laptop run, server setup, config reference.
- `.agents/RECORD.md`: see Record Updates.

Read only: `docs/design/HANDOFF.md`, `docs/design/design-reference/*.dc.html` (already committed on this branch).

## Key Code Context (What)

`plane` CLI JSON (installed from plane-cli master f953eb9):
```text
plane --json issues list --project FRONTENDWO --workspace it-payroll-2026 --all [--label L]
→ {"workspace","project","issues":[{"id","reference":"FRONTENDWO-12","title","state":"Todo","project":"FRONTENDWO",
   "url","body_html","priority":"high","labels":["klip-frontend"],"assignees":[{"id","display_name"}],"updated_at"}]}
plane --json labels list --project FRONTENDWO          → {"labels":[{"id","name"}]}
plane --json projects members --project FRONTENDWO     → {"members":[{"id","display_name","email",...}]}
plane --json states list --project FRONTENDWO          → {"states":[{"id","name"}]}  (Backlog, Todo, In Progress, Done, Cancelled)
plane issues state FRONTENDWO-12 --state "In Progress" [--project P] [--workspace W]
plane issues comment FRONTENDWO-12 --body-file <path> [--project P]
```
Errors: non-zero exit, `--json` error envelope `{"error":{"code","message"}}` (e.g. `auth_error`).
The CLI picks credentials from `PLANE_CLI_PROFILE` (e.g. `~/.config/plane-cli/it-payroll.json`); without it, it uses a different default account. Owner Plane user id: `13339348-d72f-4ad9-99f8-488e10dc1d22` (richardo.christjia).

Agent SDK (`@anthropic-ai/claude-agent-sdk@0.3.332`, types `sdk.d.ts`):
```ts
import { query } from "@anthropic-ai/claude-agent-sdk";
for await (const m of query({ prompt, options: {
  cwd, model: "sonnet", allowedTools: ["Read","Grep","Glob"], maxTurns: 40,
  env: allowlistedEnv, settingSources: [],                 // no user skills/hooks in the draft
  outputFormat: { type: "json_schema", schema: DRAFT_SCHEMA },
}})) {
  if (m.type === "result") { /* m.subtype "success" | "error_*"; m.structured_output holds the JSON */ }
}
```
Probed: with no `ANTHROPIC_API_KEY`, the init message reports `apiKeySource: "none"` and the call succeeds on the local login.

Hook payloads (probed from a real `claude -p … --settings s.json --session-id <uuid>` run; command hooks receive JSON on stdin):
```text
UserPromptSubmit: cwd, hook_event_name, permission_mode, prompt, prompt_id, session_id, transcript_path
Stop:             background_tasks, cwd, effort, hook_event_name, last_assistant_message, permission_mode,
                  prompt_id, session_crons, session_id, stop_hook_active, transcript_path
```
`session_id` equals the `--session-id` passed. PreToolUse/PostToolUse carry `tool_name` and `tool_input` (Bash: `tool_input.command`; Edit/Write: `tool_input.file_path`). Settings file shape:
```json
{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"curl -s -m 2 -X POST -H 'X-Hook-Token: <t>' --data-binary @- http://127.0.0.1:<port>/internal/hooks/<sid>"}]}]}}
```

Child-process pattern to follow (`~/Development/Richardo/pullpage-bot/src/lib/engines/agy.ts`): strip billing keys from env, drain stdout, own the timeout:
```ts
export function agyEnv(env: Record<string, string | undefined>) {
  const { GEMINI_API_KEY: _g, GOOGLE_API_KEY: _k, ...rest } = env;
  return rest;
}
```

Gitea (token `GITEA_TOKEN` can push to all 5 repos; default branch `master` on each; `tea` not installed):
```text
GET   https://itpayroll-git.klgsys.com/api/v1/repos/ITPayroll/{repo}/pulls?state=all&limit=50   (Authorization: token $GITEA_TOKEN)
PATCH https://itpayroll-git.klgsys.com/api/v1/repos/ITPayroll/{repo}/pulls/{n}  {"base":"development"}
pull: { number, title, html_url, state: "open"|"closed", merged: bool, head: { ref }, base: { ref } }
```

pick-tier workflow config read by approve-plan in each worktree (`<worktree>/.agents/workflow.json`):
```json
{ "baseBranch": "origin/development", "branchPrefix": "xenon/FRONTENDWO-12/" }
```

## Implementation Algorithm (How)

**Process and routing.** `server.ts`:
1. Load config.
2. Bind guard: host not in {127.0.0.1, ::1, localhost} requires `owner.planeUserId`. Otherwise print `xenon: refusing to bind <host>: no login configured (owner.planeUserId)` and exit 2.
3. Open the DB and run migrations.
4. `const app = next({ dev, hostname, port })`, `await app.prepare()`.
5. `http.createServer(handler)`, where the handler:
   - routes `/auth/*`, `/api/*`, `/internal/hooks/*` to our handlers;
   - else applies the auth middleware (redirect to `/login`), then calls `app.getRequestHandler()`.
6. `server.on('upgrade')`:
   - `/ws/events` and `/ws/terminal/:id`: cookie check, then the `ws` server.
   - Anything else in dev goes to `app.getUpgradeHandler()` (HMR).
7. Start sessions recovery, the detectors' poll loop (every 3 s) and auto-sync if enabled.

**Config** (`xenon.config.json`, validated, path from `XENON_CONFIG`, default `./xenon.config.json`):
```json
{ "host":"127.0.0.1","port":4600,"publicUrl":"https://xenon.example",
  "owner":{"planeUserId":"13339348-..."},"allowedPlaneUserIds":["13339348-..."],
  "plane":{"host":"http://10.110.100.48:8082","workspace":"it-payroll-2026","project":"FRONTENDWO","profile":"~/.config/plane-cli/it-payroll.json"},
  "gitea":{"host":"https://itpayroll-git.klgsys.com","owner":"ITPayroll"},
  "lavish":{"localUrl":"http://127.0.0.1:4387","publicUrl":"https://lavish.xenon.example"},
  "worktreeRoot":"~/.xenon/worktrees","maxConcurrent":2,"autoSync":{"enabled":false,"minutes":10},
  "projects":[{"planeLabel":"klip-frontend","repoPath":"~/Development/KLG/klip-frontend","giteaRepo":"klip-frontend","baseBranch":"development","stack":"React 19 + Vite","color":"#A3E635"}] }
```
Secrets live in `.env` only: `GITEA_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` (optional on a laptop logged in to `claude`), `XENON_COOKIE_SECRET`.

**Auth.**
- `POST /auth/login {token}`:
  1. Rate-limit check: more than 5 failures in 60 s per IP gives 429, without calling Plane.
  2. `fetch(plane.host + "/api/v1/users/me/", {headers:{"X-API-Key":token}})`.
     - 200 with `id === owner.planeUserId`: create a session (32 random bytes, base64url). Store only `sha256` in `auth_sessions(id_hash, created_at, expires_at, display_name)`. Set cookie `xenon_session`: `HttpOnly; Secure` (omit Secure when `publicUrl` is http://localhost); `SameSite=Lax; Max-Age=604800; Path=/`.
     - 200 with another id: 403 "not allowed".
     - 401/403: "invalid token".
     - Network error: 502 "Plane unreachable".
- Never log or store the token.
- `POST /auth/logout` deletes the session.

**Sync.**
1. Run `plane --json issues list --all` for the project.
2. Run `labels list` and `projects members`, which feed the Plane check.
3. Upsert tickets:
   - Insert new refs as `new` with `first_seen_at`.
   - For existing refs, update fields. If `updated_at` is newer than the draft's `ticket_updated_at`, set `changed_since_draft`.
   - States Done/Cancelled set `archived`.
4. Emit `sync.progress`, `sync.finished`, or `sync.failed {kind}`, where `auth_error` maps to kind `auth`.
5. Check open PRs and merged state for tickets in `pr_open`.

Sync never calls draft.

**Label rule** (before any SDK call): `registered = ticket.labels ∩ config.projects[].planeLabel`.
- 0 → needs_info `{kind:'no_label'}`, with the comment "Add one of: …".
- 2 or more → needs_info `{kind:'multiple_labels'}`, with the comment "This ticket is labelled A and B. Each session works in one repo, so please split it into one ticket per repo."

**Draft.**
1. Ensure the worktree. Path: `<worktreeRoot>/<giteaRepo>/<ref>`.
   - If missing: `git -C repo fetch origin <base>`, then `git -C repo worktree add --detach <path> origin/<base>`.
2. Run the SDK `query` with the draft system prompt and schema:
   - `kind` ('prompt'|'needs_info'), `skill` ('forge'|'diagnose-bug'), `model` ('sonnet'|'opus'), `confidence` ('low'|'medium'|'high'), `openQuestions` string[], `filesLookedAt` string[], `prompt` string, `planeComment` string.
   - The draft prompt must tell the agent: the ticket ref `FRONTENDWO-<n>` (and that it, not the repo's AGENTS.md project, is the ticket to read with `plane issues view`), title, body, the repo, and to answer from code only. A title-only ticket with no description leans needs_info.
3. Post-rules: a `[Bug]` title prefix forces `diagnose-bug`. An empty `prompt` with `kind:'prompt'` becomes needs_info.
4. Save the draft and emit `draft.progress` / `draft.ready`.

**Approve.**
1. Plane check passes (no foreign members), or the server returns 409 with the reason.
2. If running sessions ≥ `maxConcurrent`, set `queuePosition` and stop.
3. Otherwise start:
   1. Sync 1: `git -C wt fetch origin development`. Require `git status --porcelain` to be empty and `git rev-list --count origin/development..HEAD` to be 0, else block with a reason. Then `git -C wt checkout --detach origin/development`.
   2. Write `.agents/workflow.json`. Append `.agents/workflow.json` to `$(git -C wt rev-parse --git-common-dir)/info/exclude` if absent.
   3. Write-back: state In Progress plus the start comment.
   4. Pick the lowest free enabled slot. Agents by slot are 1 he, 2 ne, 3 ar, 4 kr, 5 rn.
   5. `HostRunner.start`.
4. When a session ends, start the next queued ticket.

**HostRunner.**
- Spawn: `pty.spawn("claude", ["--session-id", sid, "--settings", settingsPath, "--model", model, "-n", ref, firstPrompt], { cwd: wt, cols, rows, env })`.
- `env` is exactly: `PATH, HOME, USER, SHELL, LANG, TERM=xterm-256color, PLANE_CLI_PROFILE, GITEA_TOKEN`, plus `CLAUDE_CODE_OAUTH_TOKEN` when set. Never `ANTHROPIC_API_KEY`.
- `firstPrompt` is `"/forge " + prompt` or `"/diagnose-bug " + prompt`.
- Keep a ring buffer of the last 2 MB of output per session for replay, and persist its tail on exit.
- Resume after a server restart: for each session that was running, offer "Resume", which spawns `claude --resume <sid> --settings …` in the same worktree.
- Restart (Failed): spawn a fresh session in the same worktree with the approved prompt.

**Hooks.**
- `/internal/hooks/:sid` checks `X-Hook-Token` against the per-session random token stored in the DB, then maps the event:
  - UserPromptSubmit, PreToolUse, PostToolUse → `working`. The tool label is `Bash: <first 40 chars of command>`, or `Edit: <basename of file_path>`, or the tool name.
  - Stop, or Notification → `waiting_on_you`.
  - SessionEnd → `ended`.
- Emit `session.status` and record the last event.

**Detectors** (3 s poll per running session):
- **plan_ready:** glob `wt/.lavish/*.html` for a file containing "Acceptance Criteria" with mtime after session start, and the last event is Stop.
- **shipping:** glob `wt/.plans/*/plan.md`.
- **PR:** every 30 s while shipping, and on Sync. Gitea pulls where `head.ref` starts with `xenon/<ref>/`. Set `pr`, `wrongBase = base.ref !== 'development'`. On first sight, write-back the PR link comment and set milestone pr_open.
- **Lavish:** regex `http:\/\/127\.0\.0\.1:4387\/session\/[0-9a-f]+` on pty output. On a new URL, set `review = {url: publicUrl + path, waiting: true}`, take the thumbnail (Playwright chromium, 1280×800 viewport, PNG to `data/thumbs/<sid>.png`), and emit `review.opened`. Set `waiting: false` on the next UserPromptSubmit.

**Write-back.**
- Each write runs the `plane` CLI and records a `writebacks` row (`ok`, `error`).
- On failure: retry once after 5 s, then emit a notification and toast. `POST /api/writebacks/:id/retry` re-runs it.
- Comments go through a temp file and `--body-file`.

**Events and notifications.**
- The bus emits HANDOFF §10 event names.
- `session.preview` is throttled to 4/s/session (last line of ANSI-stripped output).
- Notifications are created on entering waiting_on_you, a write-back failure, PR opened, and a session failure.

**UI.**
- Build each screen from its `.dc.html` (layout and copy) and HANDOFF.md (behaviour and tokens), with the Design deltas above.
- Data comes from `GET /api/state` plus `/ws/events`.
- Terminals use `@xterm/xterm` + `@xterm/addon-fit`. Keep each session's xterm mounted across tab switches.

**Fixture mode.**
- `XENON_FIXTURE=1` replaces plane/gitea/runner/draft with in-memory fakes seeded from HANDOFF §14 sample data.
- `/api/fixture/state?id=S1..S10` switches the scenario.
- A fake pty echoes input and prints scripted lines.

**Doctor.** `xenon doctor` checks each prerequisite and prints `OK`/`FAIL <hint>` per line, exiting non-zero on any FAIL:
- node ≥ 22
- `claude --version`
- `CLAUDE_CODE_OAUTH_TOKEN` set or a claude login present
- `ANTHROPIC_API_KEY` absent
- `plane --version` and `plane --json auth status` via the profile (user id = owner)
- `GITEA_TOKEN` can read each repo
- each repoPath is a git repo with `origin/development`
- labels exist in Frontend Work
- Lavish reachable at `lavish.localUrl`
- Playwright chromium installed
- config valid

## Anti-Goals (Out of Scope)

- Multiple users, roles, SSO, sign-up. Teammates would each need their own Claude token.
- Containers or VMs per session (the `SessionRunner` interface leaves room; only `HostRunner` exists).
- API-key billing paths; any use of `ANTHROPIC_API_KEY`.
- A chat-bubble UI; an embedded or interactive Lavish editor.
- Creating or editing Plane tickets beyond comments and state changes.
- Merging PRs, or changing approve-plan/ship-plan skills.
- Mobile layouts.
- Provisioning the server itself (phase 7 ships docs, examples and `doctor`; the human runs them).

## Edge Cases & Gotchas

- **Repo checkouts.** Local clones are dirty or on other branches (Athenix on `search-tidy`, hcplus_mobile has 12 changed files). Never run checkout or reset in the main clone. Everything goes through worktrees from `origin/<base>`.
- **Local `development`** is checked out in 4 of 5 main clones, so it can't be fast-forwarded safely. That's why the base is always `origin/development`.
- **AGENTS.md conflicts.** klip-frontend's AGENTS.md points agents at Plane project KLIP, which returns 403 for this account. The first prompt must name `FRONTENDWO-<n>` and say to read it with `plane issues view FRONTENDWO-<n>`.
- **Priority.** Most real tickets have priority `none`, so the tie-break by `updated_at` matters.
- **Lavish thumbnails.** forge also opens Lavish pages for questions. Only a page with "Acceptance Criteria" means Gate 2. Other pages still show "Review waiting" (kind `questions`).
- **Hook delivery.** Hooks run `curl` from the session's environment, so `curl` must exist. The hook command must never block the agent (`-m 2`, ignore failures).
- **Terminal focus.** When the terminal has focus, only ⌘1–⌘5, ⌘\ and ⌘⇧E are intercepted (HANDOFF §9).
- **Native module.** node-pty must be rebuilt per platform. The server and the laptop each run `npm ci`.
- **Next custom server WS.** In dev, forward non-app upgrades to Next's upgrade handler, or HMR breaks.
- **Cookies.** `Secure` cookies don't set over plain http. Allow http only when the host is loopback (laptop dev).
- **Plan limits.** Claude usage limits surface as CLI output. The session just waits, so show the last line. Don't build special detection.
- **Retarget safety net.** ship-plan opens its PR against the repo's default branch unless the CLAUDE.md rule wins. The base check + Retarget covers it.
- **Gitea user scope.** `GITEA_TOKEN` may lack `/api/v1/user` scope (probed 403 there). Use repo endpoints only.

## Navigation Anchors

- `server.ts`: startup, guard, routing, upgrades.
- `src/server/sessions.ts`: `approve()`, `startNext()`, `onExit()`.
- `src/server/runner.ts`: `SessionRunner`, `HostRunner.start()`.
- `src/server/sync.ts`: `sync()`, `planeCheck()`.
- `src/server/draft.ts`: `draftTicket()`, `labelRule()`.
- `src/server/detectors.ts`: `tick()`.
- `src/app/(shell)/layout.tsx`: rail + header shell.
- `src/components/Avatar.tsx`: ported geometry.
- `docs/design/HANDOFF.md`: §3 (model), §4 (status), §5 (tokens), §8 (screens), §9 (keys), §10 (API).

## Dependency Mappings

New npm packages (exact versions pinned at install):
- Runtime: `next@16.2.11`, `react@19.2.4`, `react-dom@19.2.4` (same as pullpage-bot), `@anthropic-ai/claude-agent-sdk@0.3.332`, `node-pty@1.1.0`, `@xterm/xterm@6.0.0`, `@xterm/addon-fit`, `ws@8.23.0`, `playwright` (thumbnails).
- Dev: `typescript`, `@types/node`, `@types/react`, `@types/ws`, `tsx`, `vitest`, `@playwright/test`, `@axe-core/playwright`.
- Fonts: Inter and JetBrains Mono via `next/font`.

Built in: `node:sqlite`, `node:child_process`, `node:crypto`.

External binaries: `claude` (Claude Code CLI), `plane` (plane-cli ≥ f953eb9), `git`, `curl`.

## Test Strategies

- **Sync:** a stub `plane` executable (a node script on PATH in tests) returns canned JSON and records argv. It drives sync, label rules, Plane check, write-back and the "no write before Gate 1" test.
- **Worktrees:** temp bare repo as `origin` with a `development` branch plus a clone as the "main checkout". Test sync 1 (remote gains a commit), dirty/commit refusal, workflow.json + exclude, and an untouched main checkout.
- **Draft:** inject the SDK `query` function. Assert options (tools, cwd, env, settingSources) and the post-rules. No real SDK call in CI.
- **Runner:** inject the `pty.spawn` function and assert argv and env. Scrollback replay goes through a fake pty.
- **Hooks:** POST recorded payloads (shapes in Key Code Context) and assert status transitions and token rejection.
- **Gitea:** a local http stub. Test the PR lookup by head prefix, wrongBase, the Retarget PATCH body, and merged → done.
- **Auth:** a stubbed Plane `/users/me`. Test the owner, another user, an invalid token, the rate limit, and that the token doesn't appear in the DB or logs.
- **Server:** start the bind guard as a child process and assert exit code and message. Test 401/redirect for each route class.
- **E2E (Playwright, fixture mode):** walk each screen, shortcuts and states S1–S10, and run an axe scan.
- **Commands:** `npm run lint`, `npm test`, `npm run e2e`.

## Record Updates

- Bootstrap: create `.agents/RECORD.md` with `~/.claude/skills/forge/record-preamble.md` as its body, copied verbatim, followed by these entries:

```
- (queue) The ticket queue is the open tickets of Plane project Frontend Work, read through the `plane` CLI on Sync.
- (queue) A ticket's repo is chosen by its single Plane label, matched against the label-to-repo config.
- (queue) Tickets sort by waiting-on-you first, then running, then Plane priority, then most recent update.
- (draft) The draft agent runs through the Agent SDK with only read-only tools and never edits files.
- (draft) Drafting starts only when the user asks for it on a ticket, never on Sync.
- (sessions) Each approved ticket runs one `claude` CLI session in a pty, inside its own git worktree.
- (sessions) Sessions start through a session-runner interface whose only implementation runs `claude` on the host.
- (sessions) The worker is bounded by a configured session cap, two by default, and further approvals wait in line.
- (sessions) Sessions and the draft agent receive only an allowlisted set of environment variables.
- (sync) A session starts from a freshly fetched `origin/development`, never from a local branch.
- (status) Session status comes from Claude Code hooks passed to each session through `--settings`.
- (plane) The app writes to Plane only after the human approves a ticket's prompt.
- (delivery) Pull requests are opened by ship-plan inside the session, and the worker finds them through the Gitea API by branch prefix.
- (delivery) Every pull request targets `development`, and a pull request found with another base is flagged for retargeting.
- (server) The app is served through an HTTPS reverse proxy and refuses to bind a non-loopback address while no login is configured.
- (auth) Login is handled by verifying a Plane API token against Plane's current-user endpoint, which must match the single configured user.
- (auth) The app keeps its own session cookie and never stores the Plane token used to log in.
- (billing) Sessions and the draft agent authenticate with the owner's Claude subscription token, and `ANTHROPIC_API_KEY` is never passed to them.
- (audit) The app persists every login, approval, external write and session start or stop to an audit log with actor and time.
- (deploy) The app runs on a company server for a single user, and multi-user access is out of scope.
- (state) The app persists tickets, drafts, sessions and milestones to SQLite.
```

## Divergences

- Phase 1: node-pty, claude-agent-sdk, xterm, axe and playwright (runtime) are not installed yet; they are added in the phase that first imports them. Fixture mode login accepts token `fixture` and falls back to `xenon.config.example.json` and a fixed cookie secret so it runs without any setup.
- Phase 3: added `block_kind` column (migration 2) on drafts so needs_info drafts keep `no_label`/`multiple_labels`; Gate 1 ticket routes live in `src/server/tickets.ts` (not api.ts) and the writeback retry route is wired in server.ts.
- Phase 4: node-pty 1.1.0 installed (with a `postinstall` chmod of its prebuilt `spawn-helper`); `approve` lives at `/api/tickets/:ref/approve` via `Tickets` and delegates to `src/server/sessions.ts`. Added `Sessions.recover()` (stale running rows become `interrupted` at boot) and `POST /api/sessions/:id/resume`. Terminal WS: text frames are input, a JSON `{type:"resize",cols,rows}` frame is a resize. Final session status is `failed` when the pty exits with no PR, else `ended`. vitest `testTimeout` raised to 30 s.
- Phase 5: `playwright` added to dependencies (browser binary unverified). Projects CRUD and full settings PUT from HANDOFF §10 are not built: projects stay in the config file (GET projects, POST checks), `PUT /api/settings` stores UI preferences only. Added `Sessions.onOutput`/`beforeEnd` hooks, `GET /api/sessions/:id`, `POST /api/tickets/:ref/retarget`, `/api/notifications*`, `/api/audit`, `/api/thumbs/:sid.png`; `/api/sync` also runs the merged-PR check; `GET /api/state` now returns real state outside fixture mode.
- UI (A): `next build` cannot run here (Next cannot resolve TypeScript 7), so pages were checked via the dev server; "Latest from Plane" uses `updatedAt`; theme is stored in localStorage, not `PUT /api/settings`.
- UI (B): `/api/checks` also returns `claude {tokenSet, version}` (runs `claude --version`); GET `/api/state` adds `me` (Plane display name, shown on Settings next to Sign out, not in every header). Settings projects table and max-concurrent are read-only (config file owns them; Edit/Remove/stepper disabled). Fixture mode gained detail routes, a scripted terminal and registered projects (`fixtureApi`, `fixtureTerminal`). Failed-session "Open terminal history" shows the last output line only (scrollback is not exposed by the API).

## Review divergences
- Review (review.md): plan assumed per-IP login limit; behind nginx it is global (A1). Skip semantics (A4) were not specified in the plan.

## Divergence note (blast-radius review)
No code changed. Review proof scripts ran against temp git repos only; the user real klip-frontend was only read (branch -r, worktree list).

## Falsify divergences
- Falsify ruled A1-A5, A7 fix/narrow (A5 narrowed to an Origin compare only, no Content-Type rule); A6, B1, B3 left open; B2 dismissed. See falsify.md. A1 fix also needs `X-Real-IP` in deploy/nginx.example.conf.

## Fix divergences
- A4 is fixed narrower than falsify's ruling ("keep archived=1 once set"): sync keeps archived only when the row was archived while its previous Plane state was open (a skip), so a ticket reopened in Plane after Done/Cancelled still comes back as the plan says (src/server/sync.ts upsert).
- A2/A3: the 409 for a second approve of a starting ref is checked in approve() before the capacity branch, not at the top of start(), so it also holds at maxConcurrent=1 (falsify's placement would queue it there).
- A5: Playwright now opens the app on `http://localhost:4600` (the example publicUrl); on `127.0.0.1` the browser's Origin no longer matches and POST/WS get 403.

## Simplify/deslop pass
Behaviour-preserving cleanup of server.ts, auth.ts, api.ts (shared cookie-id parse, body helper, projects helper, dead `expandHome` line removed). No divergence from spec. Deslop found nothing further (remaining `as any` are sqlite row casts).

## Verify divergences
- `next build` failed because Next 16.2.11 requires `typescript/lib/typescript.js` (TS JS API), which TypeScript 7 (native) does not ship. Set `typescript.ignoreBuildErrors` in `next.config.ts`; type checking stays with `npm run lint` (tsc 7). Build now passes.
- e2e login test: `getByRole("alert")` matched Next's route announcer too; filtered by text.
