# Context pack

BASE: 00cd71e (merge-base of main and HEAD efbaf8c)
CHANGED: 58 source/test/config files, +4557/-1 (excluding .plans, docs/design, lockfile)

## What this change does
Greenfield single-user web app: pulls Plane tickets, drafts a prompt with a read-only Agent SDK agent (Gate 1), runs the real `claude` CLI in a pty with hooks, shows sessions in a browser terminal, tracks Gitea PRs. One Node process (Next.js 16 custom server) serves pages, API and WebSockets. Spec: `.plans/xenon-bot-app/plan.md`.

## Files (module map)
- `server.ts` — entry; routing and auth gate, WS upgrade (`:136`), bind guard
- `bin/xenon.ts` — `xenon doctor` CLI; `src/server/doctor.ts` checks
- `src/server/config.ts` — config.json + env loading, bind guard (`:71`), `LOOPBACK` (`:21`)
- `src/server/auth.ts` — Plane-token login, cookie (`:28`), rate limit (`:42`), request gate (`:81`)
- `src/server/hooks.ts` — hook settings file writer (`:10`), token-checked handler (`:31`)
- `src/server/runner.ts` — pty spawn, env allowlist `ENV_KEYS` (`:26`), `ptyEnv` (`:30`)
- `src/server/sessions.ts` — session lifecycle, slots/queue, terminal WS, `/api/sessions/*`
- `src/server/draft.ts` — Agent SDK draft; `draftEnv` (`:32`); tools Read/Grep/Glob only
- `src/server/tickets.ts` — `/api/tickets/:ref[/prompt|draft|redraft|skip|comment|approve]` (`:25`)
- `src/server/sync.ts`, `plane.ts`, `gitea.ts`, `writeback.ts`, `detectors.ts`, `worktree.ts`, `thumbnail.ts`, `notifications.ts`, `audit.ts`, `events.ts`, `db.ts` (node:sqlite), `fixture.ts` — integrations and state
- `src/server/api.ts` — misc `/api/*` (`:80`: notifications, audit, sessions GET, retarget, projects, checks, settings)
- `src/lib/{domain,store}.ts(x)` — shared types, client store; `src/app/**` pages (login, agents, queue, tickets/[ref], sessions/[ref], settings); `src/components/*` UI
- `deploy/*` — nginx and systemd examples; `xenon.config.example.json`

## API / WS contracts (routing in `server.ts:74-128`)
- `POST /auth/login` {token} -> sets `HttpOnly; Secure; SameSite=Lax` cookie (7d); 401 invalid/non-owner, 429 after 5 fails/60s. `POST /auth/logout`.
- `POST /api/sync`; `GET /api/state`; `GET /api/plane-check`; `GET /api/thumbs/:id.png`; `POST /api/writebacks/:id/retry`; `/api/fixture/state` (fixture only).
- `/api/tickets/:ref/*` -> `tickets.ts:25`; `/api/sessions/:id[/input]` -> `sessions.ts` (input `{data}` written verbatim to pty).
- `POST /internal/hooks/:sid` header `X-Hook-Token`; bad/unknown -> 401 (`hooks.ts:31`).
- WS: `/ws/events` (bus), `/ws/terminal/:id` (scrollback replay, input, resize). Both need the cookie.
- Shapes: `src/lib/domain.ts`.

## Trust boundaries
- Auth: every page/API/WS needs session cookie; exceptions `/login`, `/auth/login`, token-guarded `/internal/hooks/*`, `/_next/*` (`auth.ts:81`). Owner id must equal `config.owner.planeUserId`; pasted token is not persisted.
- Hooks token: per-session, timing-safe compare, curl posts to 127.0.0.1 only.
- Env allowlist: pty gets only PATH, HOME, USER, SHELL, LANG, PLANE_CLI_PROFILE, GITEA_TOKEN, CLAUDE_CODE_OAUTH_TOKEN (+TERM); `ANTHROPIC_API_KEY` never passes (`runner.ts:26`, `draft.ts:32`).
- Bind guard: non-loopback host with no owner exits non-zero (`config.ts:71`).

## Test entry points
- `npm run lint` (tsc --noEmit), `npm test` (vitest run), `npm run e2e` (Playwright, fixture mode `XENON_FIXTURE=1`).
- `tests/{core,sync,draft,sessions,milestones,doctor,ac-server}.test.ts` — `npx vitest run tests/<name>.test.ts`; `e2e/app.spec.ts` — `npx playwright test`.

## Acceptance criteria
Not inlined to stay in budget: 27 automated criteria at `plan.md:62-90`, verbatim; manual (outside automated verification) at `plan.md:92-102`, all marked `manual:`.

## Do not re-derive
- KNOWN ISSUE: `next build` fails here (TypeScript 7 not found; `package.json` pins `typescript: 7.0.2`). Not part of this change; do not chase it. `npm run lint` is the type check; `npm run dev`/`start` use tsx.
- Fixture login accepts literal token `fixture` only when `XENON_FIXTURE=1` (`auth.ts:49`).
- Cookie `Secure` omitted only for http loopback publicUrl (`auth.ts:27`).
- Known open risks: `.plans/xenon-bot-app/risks.md`. Tier L, phased loop: `tier.md`.

## Diff
Diff is not inline (about 4.5k source lines; over budget). Print per group with `git diff 00cd71e...HEAD -- <paths>`:
- server: `server.ts bin src/server`
- UI: `src/app src/components src/lib`
- tests/e2e: `tests e2e vitest.config.ts playwright.config.ts`
- config/deploy: `package.json tsconfig.json next.config.ts deploy xenon.config.example.json README.md`
