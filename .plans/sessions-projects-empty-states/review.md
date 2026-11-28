# Review: sessions-projects-empty-states vs origin/main

Single run of interrogate, four angles (correctness A, security B, structure C, tests D), all read-only, sonnet. Context pack used. No repo review skill/agent exists (no `.claude/`, `.agents/` holds only RECORD.md).

## Intent
Own pages /sessions and /projects with loading/empty/failed states, Settings retitled, public exact-path /icon.svg through the auth gate. No API change.

## Act on
None. Nothing met the proof bar (a real run showing it, or a failing test). The strongest candidate is first in Consider.

## Consider
1. Sessions shows "No sessions yet" on a JSON 5xx from /api/state (A; C #2 raised the Projects/Sessions inconsistency). `src/lib/store.tsx:68-70` `refresh` has no `r.ok` check, so `{error:"internal"}` normalises to EMPTY, `error=false`, `loaded=true`. Sessions (`src/app/sessions/page.tsx:25,31`) then renders the false empty state; Projects shows "didn't load" only because it keys on empty data. AC5 is met only for network/non-JSON failure, which is exactly what the e2e uses (`e2e/app.spec.ts:198`, `status:500, body:""`). Proof so far: a simulation of the store logic (scratch p.mjs) printed `sessions: 0 error flag: false`; not run in a browser. Fix: `if (!r.ok) throw new Error()` after the 401 check, plus an e2e with `body:'{"error":"internal"}'`. I read store.tsx myself and confirm there is no `r.ok` check. Promote to Act on if a real-browser run confirms. Note the line is pre-existing; this branch newly depends on it.
2. Projects failed-state keyed on empty data, not `error` (C #2, A): `src/app/projects/page.tsx:11-23`. Same root cause as 1; fixing `refresh` makes both consistent.
3. Live-first sort e2e may not catch a removed sort (D #1): `e2e/app.spec.ts` ~175-181 only checks first row looks live. Unproven (mutation could not be run; e2e would not start in the scratch copy).
4. Failed/interrupted row assertions loose (D #2): `toContainText(/failed/i)` can match the ticket title. Unproven.
5. AC5 skeleton frame has no assertion (D #3, known gap in risks.md). Also the "No sessions yet count 0" check is vacuous on /projects. Add a delayed `/api/state` route test.
6. Duplicated `LIVE`, `agentOf` and newest-per-ticket Map from `src/app/sessions/[ref]/page.tsx:14,16,28-29` into `src/app/sessions/page.tsx:9-17` (C #1). Not diverged; export from store.tsx if wanted.

## Noted
- Favicon `<link rel=icon>` asserted on /login only, not signed-in pages (D #5).
- Test indentation at `tests/core.test.ts:105` (D #4).
- Empty/skeleton markup repeated across pages (C #3); extract only at a third use.
- Pre-existing `/_next/` prefix allowlist at `src/server/auth.ts:93` lets traversal-looking paths past the gate; whether Next resolves them is unconfirmed, not in this diff (B #1).
- Not run by anyone: lint, playwright e2e in the real repo, axe, trailing-slash behaviour, real HTTP response of /icon.svg.

## Dismissed
- C #4 (unguarded `!!rows.length` list render): harmless, reviewer itself said no action.
- Security on gate change: 11 crafted paths (`//icon.svg`, `/icon.svg/`, `%69con`, `%00`, case, `;`, `..`) all 302 except exact `/icon.svg` (query/fragment stripped). Gate test mutation (`startsWith`) fails vitest 1/12, so the unit test guards exactness. No finding.

## Agreement map
A and C independently noted Sessions and Projects use different failed-state rules (strongest signal). B and D found the gate and its test solid. Verified: `npx vitest run tests/core.test.ts` 12/12 passes; `npm run lint` clean (C).

## Blast radius
Cites context-pack.md; no overlap with Consider 1-6 above.

**The one fact it is safe because of:** the gate matches `path === "/icon.svg"` on the pathname `server.ts:76-81` already parsed (query stripped), so only that exact path skips auth. Proven (step 4): throwaway vitest in scratchpad (`gate.test.ts`, copied into tests/ for the run, then removed) drove the real `Auth.gate` through a real `http` server. `/icon.svg` and `/icon.svg?abc` returned 200; `/icon.svg.map`, `/settings`, `/projects`, `/sessions` returned 302 and `/api/state` 401. Test passed.

**Confirmed risks:** none.

**Cleared**
- Settings projects section: only in-repo links to `/settings#projects` were the old Shell.tsx rail item (replaced). `Reconnect` banner (`Shell.tsx:137`) links to `/settings`, which still exists. `check` is still used in settings/page.tsx:18,34, so no dead var.
- Rail: Sessions `on` is a prefix match (covers `/sessions/<ref>`), Projects `on` is exact, so it does not light for `/projects/x`, but no such route exists. Old rail href went to the active session or `/queue`; that behaviour is intentionally gone.

**Unconfirmed / minor**
- `docs/design/HANDOFF.md:45,53,465` still describe Projects at `/settings#projects` and title "Projects & settings". Stale docs only.
- Not run: real Next serving `/icon.svg` (`.next` here is stale, has no icon or new routes), browser tab icon (AC9 manual).

## Falsify

- **fix**: `refresh` (src/lib/store.tsx:68-70) has no `r.ok` check (Consider finding, AC5). Reproduced with a temporary Playwright spec (removed): `/api/state` fulfilled as 500 with JSON `{"error":"internal"}` (the exact body server.ts:138 sends on a real server error) shows "No sessions yet | Open queue" on /sessions, but "Projects didn't load | Retry" on /projects. The existing e2e (e2e/app.spec.ts:198) uses an empty body, so `r.json()` throws and it passes. Who hits it: anyone when the server throws; harm is a wrong message (says "no sessions" when the state is unknown) that clears on reload, but it breaks written AC5. /projects is not affected, because it keys off an empty projects list (config-driven, never legitimately empty). Cheapest fix: after the 401 line add `if (!r.ok) throw new Error(String(r.status));` so the existing catch sets error. Proof test: change e2e/app.spec.ts:198 to `contentType: "application/json", body: '{"error":"internal"}'`; fails now, passes after.
- **leave open**: docs/design/HANDOFF.md:45,53,465 still place Projects at /settings#projects. Stale design doc, no runtime effect. Update only if the doc is kept current by convention.
