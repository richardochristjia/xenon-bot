# Agents home revamp

## Problem
Home shows five tiles and four tickets by last edit. Its current y/n controls send input to any waiting session, even though a generic wait does not establish a binary question. The supplied redesigned home needs real creation time, unseen state, and actions that match the current interaction.

## Solution
Implement the approved desktop honeycomb and compact phone roster on `/`, with a real Needs you list and all-open-ticket feed. Add creation time to Plane CLI JSON first, then carry it through Xenon sync/SQLite/state. Preserve Queue, login, capacity, themes, explicit drafting, notifications and recovery. Use the handoff for visuals, not as a mock data source.

## Dialectical Outcomes (Why)
- User chose **1A**: `~/Downloads/HOME-PAGE.md` and newer `~/Downloads/01 · Agents (home)-html.zip` win over the older five-tile artboard. The export is a visual reference, not production code. No competing visual direction.
- User chose **2A**: real state and interactions, not a visual-only change. Distinguish unseen from undrafted; do not infer yes/no from a wait or unstructured output.
- User chose **A**: true Plane creation time, authorizing a companion `plane-cli` change. Installed CLI probed with a loopback stub: `description_html` became `body_html`, `updated_at` survived, `created_at` was dropped. No production data used. Do not silently sort by edit time.
- 390px probe: authenticated fixture before = 554px document width, reference = 480px. Use responsive roster and reflow, not a shrunk canvas. The export's reply only changes mock state; not proof of real PTY support.
- Tier L: cross-repo rollout, SQLite migration, server API and session input changes; roughly 20 source/test files and several hundred changed lines. Keep reset/signed-out behavior and Plane write boundaries untouched.

## Relevant Files (Where)
Paths below are repo-root-relative to `/Users/167560.KEVIN/Development/CLI/xenon-bot` unless marked `plane-cli`.
- `src/app/page.tsx`, `src/app/globals.css`, `src/components/Shell.tsx`, `src/components/Avatar.tsx`, `src/components/ui.tsx`: stage, requests, feed, header and shortcut behavior, extending shared components without restyling other pages. New focused home modules as needed.
- `src/lib/store.tsx`, `src/lib/domain.ts`: typed payload and home projections; keep Queue helper unchanged in behavior.
- `src/server/plane.ts`, `src/server/sync.ts`, `src/server/db.ts`, `src/server/api.ts`, `src/server/tickets.ts`, `server.ts`: date/excerpt/seen/query changes, additive migrations and authenticated mutations behind existing checks.
- `src/server/sessions.ts`, `src/server/hooks.ts`, `src/server/runner.ts`, `src/server/notifications.ts`: actual status, ages, exit metadata, optional confirmed interaction/reply and notification identity. `src/app/tickets/[ref]/page.tsx`, `src/app/sessions/[ref]/page.tsx`: seen/recovery navigation where needed, not redesigns.
- `src/server/fixture.ts`, `e2e/app.spec.ts`, `tests/sync.test.ts`, `tests/sessions.test.ts`, `tests/core.test.ts`: deterministic fixture and regression coverage.
- `plane-cli`: `src/shared/domain/model.rs`, `src/features/issues/adapters/plane_issues.rs`, `src/features/issues/application/testing.rs`, `tests/cli.rs`: optional `created_at` adjacent to `updated_at`, adapter and wire-level fixture test. Upstream snapshot `origin/master` examined at `f953eb9ca455fee22debe2304d1d054f57de168a`.
- `.agents/RECORD.md`: only approved matching entries at final verification. `README.md` / deployment docs: minimum companion CLI capability and upgrade order.

## Key Code Context (What)
```ts
// Current Agents() in src/app/page.tsx:
const needs = state.tickets.filter((t) => t.waitingOnYou);
const latest = [...state.tickets].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 4);
const replySid = peek?.session?.status === "waiting_on_you" ? peek.session.id : null;
// Current src/server/hooks.ts:
else if (ev === "Stop" || ev === "Notification") status = "waiting_on_you";
// Current src/lib/store.tsx:
export const LIVE = ["working", "waiting_on_you", "idle"];
export const liveSession = (s: XState, slot: number) => s.sessions.find((x) => x.slot === slot && LIVE.includes(x.status));
```
```rust
// plane-cli origin/master, src/features/issues/adapters/plane_issues.rs:
updated_at: optional_string(v, ["updated_at"]),
```

## Phases
1. **Plane CLI contract.** Work on a companion branch from upstream's default branch in an isolated clone under Xenon's `.git/` (never modify the dirty sibling checkout; use it only as a read-only local source). Add optional creation time to issue list JSON, preserving update time and description. Run CLI mock-server contract test. Record branch/commit and open companion PR if normal authorized tooling is available; otherwise persist a patch inside the plan folder and report that CLI delivery is pending. Never release, merge, or install on the real host. The Xenon PR must identify the companion dependency and not claim deployment.
2. **Dashboard data.** Add dates, seen state, plain-text descriptions, transition ages and exit metadata to sync/schema/state. Handle existing DB, old CLI and failed sync. Expose enough state for dashboard without adding per-ticket Plane requests.
3. **Actions and session state.** Route each action to its existing destination; replace unconditional y/n. Bind any supported reply to a trusted interaction identity and test it under races. Keep worker and hooks authoritative.
4. **Home UI.** Implement chosen desktop geometry, adaptive roster and two lower sections with shared header/navigation, statuses and keyboard/a11y behavior. Verify fixture and preserve non-home surfaces.
5. **Verify and roll out preparation.** Run suites and visual gate, document CLI-before-Xenon rollout, and make the approved Record amendments after implementation matches. Deployment and production manual checks are not automated.

## Implementation Algorithm (How)
- **Dates and seen:** Persist validated Plane creation time separately from `first_seen_at` and `updated_at`; resync fills historical dates without resetting seen. Unknown dates sort last (tie by ref), date shows unavailable and outdated CLI/resync notice shown when appropriate. Existing DB rows migrate as seen; newly imported rows default unseen. Actual open of ticket or its session detail, or an accepted draft start, marks seen idempotently for the authenticated owner. No mark on link prefetch, listing or filter. Reject unknown refs without fabricating rows. Draft failure does not undo a successful seen transition. Extract plain text from stored HTML and render as text. Empty descriptions get handoff fallback.
- **Counts:** Derive agents requiring attention from union of live waiting and open plan review attached to live session (dedup by session); keep it consistent in home header/stage indicators. Actionable ticket count includes Gate 1 and needs-info plus applicable session waits, once per ref. Bell is unread notifications, not either waiting count. Order Needs you by Plane priority (`urgent`, `high`, `medium`, `low`, `none`) then earliest wait and stable ref. Record wait start only on transition; fallback to update time for legacy records. Feed all non-archived open tickets, stable created desc. Filter All / Needs you / With agents (live) / New (undrafted). NEW badge means unseen, independent of filter.
- **Sessions:** Use configured max (1–5) and actual occupancy. Map latest failed session to an otherwise empty slot only when it still represents a recoverable ticket and has not been superseded by a newer occupant or retry. Real code if available, else honest failure label. Never count failed or decorative Og as running. Show Xenon drafting from state, never auto-draft. Sync preserves rows, separates stale/network/auth/Plane eligibility states, shows indeterminate progress unless totals are known.
- **Actions:** Gate 1 → ticket review; needs info → ticket comment review (not a direct send); Gate 2 → current usable review URL or terminal when unavailable; generic waits → terminal; failure → existing session detail recovery. Use existing local routes, home-specific shortcut dispatch only; elsewhere keep global cmd/control-number jump. `Enter` opens session from stage selection without hijacking focused controls, `n` advances actionable item except when eligible question peek owns it, `S` syncs, y/n require eligible peek, ignore editable/terminal/composition, modified or repeating keys as appropriate.
- **Quick reply safety:** Use only a trusted runtime-confirmed binary prompt with known input semantics and tied waiting notification, not mocked output markers, regex over terminal text, generic hooks, permissions dialogs or arbitrary two-option tools. Scope to live session and unique current interaction; invalidate on answer/terminal input, session state changes, replacement or exit. Recheck under the mutation, allow only y/n, consume once, write one char plus newline, acknowledge only associated note after success; on stale/rejected action keep truthful UI and refresh. Do not report working based solely on send; reconcile via existing `/ws/events`. If the runner cannot prove any real binary interaction supports that write, keep terminal fallback for that runtime and report verification/Record divergence; no fake detection to satisfy a fixture.

## Anti-Goals (Out of Scope)
No six-session support, architecture/auth/route migrations, new Plane writes, change to Queue's ordering or other screens' design, external font fetch requirement, export runtime vendoring, user-data resets, default-branch commits, merges or production rollout.

## Edge Cases & Gotchas
Creation and sync time differ; legacy rows without dates are valid. Unknown or duplicate status notifications must not inflate counters. Slot reuse, empty lists under filters, recovery after restart, sync races and keyboard n conflicts need coverage. Avoid font/layout clipping and retain light/system themes and reduced motion. Plan references and screenshots are planning artifacts; do not stage unrelated `.plans/draft-failure-notifications/` or `.lavish/` artifacts.

## Navigation Anchors
`Plane.issues` → `Sync.upsert` → `Api.state` → `normalize` / `XenonProvider` → `Agents` and `Shell`; `Tickets` handles draft starts; `Sessions.input`, terminal input, `Hooks.handle` and `Notifications` own reply lifecycle; `sortQueue` remains Queue's source of order. Main route `/` and session/ticket routes already exist.

## Dependency Mappings
No new service or framework. Plane JSON adapter → sync → state; live events invalidate normalized state. Existing React, CSS, avatars, Playwright, axe and Vitest. The only external rollout dependency is updated `plane-cli`. Local visual reference in `~/Downloads/01 · Agents (home)-html.zip` may be read to reproduce styling; snapshots at `.plans/home-ui-revamp/taste/reference/`. Never run export scripts on the app origin.

## Acceptance Criteria
1. CLI preserves distinct creation/update times and description in JSON. Home sorts by creation; Queue unchanged. NEW state survives reload/sync and clears on opening/drafting independently of undrafted filter. Descriptions wrap as inert text.
2. Each request action targets correct review, ticket or session. Confirmed current binary reply writes once and updates via events; stale, duplicate and generic sends write nothing. Unconfirmed environments fall back to terminal. Counts and notifications reconcile without reload.
3. First run/all clear/loading/sync error/full capacity/failure/slot reuse are truthful. Stale content survives sync failure; draft failures still appear in notifications; auth and session recovery unchanged.
4. Desktop follows supplied artboard; phone roster keeps same peek. Keyboard, pointer and touch, long strings, reduced motion and light/dark all work. No horizontal scroll, hidden controls or clipped focus. Contrast at least 4.5:1 on text; status readable without colour.
5. Production fixture screenshot comparison, app-relevant checker and axe passes. Non-home navigation and workflows unchanged.

### Manual checks
- manual: On deployed host verify the upgraded `plane issues list --all --json` returns the known ticket's Plane creation time; Sync and compare Home against Plane. Install companion CLI before releasing Xenon.
- manual: In a real session verify generic waits open terminal; verify actual PTY input and runtime status for each supported binary type before enabling the shortcut in production.

## Test Strategies
Run targeted `cargo test` with loopback-Plane JSON fixture in the companion clone, Xenon `npm run lint`, `npm test`, `npm run build`, authenticated fixture `npm run e2e`, and app gate in `design.md`. Explicitly test legacy migration + resync, persistent unseen vs undrafted, state/notification updates through WS, rejected/duplicated replies with fake runner, unsupported interaction fallback, real route regressions and touch/keyboard at widths named in design. Run Playwright in isolated fixture mode; do not reuse a real server on the fixture port. No standard `.harness/` fixture; optional ship-plan walkthrough gets skipped, not the existing repo Playwright and fixture-based design verification.

## Record Updates
- (home) The Agents home feed lists open Plane tickets by creation time independently of Queue priority.
- (home) Newly synced tickets remain unseen until the owner opens them or starts drafting them.
- (sessions) Home quick replies are limited to confirmed binary interactions in the selected live session.
