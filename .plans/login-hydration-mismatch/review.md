# Interrogate review: login-hydration-mismatch

Base main (merge base 2493a17). Source: context-pack.md (cited by all four reviewers). Four reviewers (correctness, security, structure, tests), model sonnet, all full-angle. No critical findings.

## Intent
> Remove React's dev-only hydration-mismatch warning on /login by rounding `at()` output in src/app/login/page.tsx to 2 decimals, and add an e2e test asserting the warning is absent. (from plan.md and context-pack.md)

## Reviewers
- A correctness: 2 nits. Fix works, test is a real guard.
- B security: no findings.
- C structure: 3 nits.
- D tests: 1 warning, 1 nit.

## Act on
1. The new test passes vacuously in production mode (tests reviewer; e2e/app.spec.ts:139-144, playwright.config.ts:6). React reports this mismatch only in dev, and `XENON_E2E_PRODUCTION=1 npm run e2e` is a documented command in this repo (.plans/home-page-update/verification.md:7,9). Proof: with `src/app/login/page.tsx` reverted to main in a scratch copy, `next build` then `XENON_E2E_PRODUCTION=1 npx playwright test -g hydrates` printed `1 passed`; the same revert in dev fails 3/3. Fix: `test.skip(process.env.XENON_E2E_PRODUCTION === "1", "hydration mismatch is only reported in dev")`, or assert a dev-only console message so the test cannot pass without a dev server. Severity: warning (a guard that silently does nothing in one mode; the fix itself is fine).

## Consider
1. `at()` is now one ~250-char line with `Math.round(v*100)/100` twice (structure; page.tsx:22). A local `r2` helper plus a named angle, verified behavior-identical over 142,932 (r, deg) pairs and `tsc --strict` clean (scratchpad/struct/t.ts). Cosmetic.
2. Comment at page.tsx:21 states cause 2 (Node/browser last-digit differences) as fact; context-pack calls it unconfirmed, and it omits why 2 decimals is safe (max coordinate 1200 fits in 6 significant digits). Reading-based, unproven by a run. Reword/hedge.
3. The narrow regex `/didn't match|hydration-mismatch/` is justified only in the plan (font error out of scope). One-line comment in the test would stop a future widening. Optional.

## Noted
- Regex is tied to react-dom 19.2.4 / next 16.2.11 wording (grep of react-dom-client.development.js); a reworded warning after an upgrade would pass silently. Positive control (fix reverted) shows it live today.
- One early fixed-run failure in a reviewer's scratch copy on port 4602 was not reproduced (6/6 and 8/8 fixed runs passed on clean ports). Likely port contention between concurrent reviewers; unconfirmed. No flakiness evidence for `networkidle`.

## Dismissed
- Including `warning` in the console type filter is unnecessary but harmless: both React messages are type `error`, and the only warnings on /login are the out-of-scope font messages, which the regex does not match.
- Security: `at()` inputs are module constants only, the test uses no credentials or backend, no auth logic changed (Tier L comes only from the path).
- Negative zero and .005 rounding edge cases: 60,522 values swept, no negatives or `-0`, all survive `toPrecision(6)`.

## Agreement map
Correctness and tests independently confirmed the fix works and the test fails 3/3 without it, passes 6/6 and 8/8 with it. Structure and tests both noted the regex scope. No disagreements. The only warning-level finding came from one reviewer, with a real run as proof.

## Blast radius
- Nothing outside the diff uses `at`. It is local to the page and called only at `src/app/login/page.tsx:31` and `:38`.
- The new test's console listener is limited to its own page. No other test listens to the console or waits for `networkidle`.
- The rounding causes at most 0.005px of visual drift.

## Falsify

Checked: playwright.config.ts:6 switches the web server to `npm run start` when `XENON_E2E_PRODUCTION=1`, and .plans/home-page-update/verification.md:7,9 documents `XENON_E2E_PRODUCTION=1 npm run e2e` as a real verification command (28 tests passed in that mode). The finding's proof (fix reverted, production build: `1 passed`; same revert in dev: fails 3/3) shows what it claims: the assertion cannot fail without a dev server. No new run made (disk limit); the existing run is enough.

- fix: new hydration e2e test passes vacuously when `XENON_E2E_PRODUCTION=1` (tests reviewer). Reproduced by the reviewer's run (see above). Who hits it: anyone running the documented production e2e command, which reports a green test that checked nothing. Harm is mild (a guard silently off in one mode, no product impact; the default dev run still guards), but the fix is one test-only line and it is not a defensive check for a product state: it makes the report honest (skipped instead of passed). Cheapest fix: first line of the test body in e2e/app.spec.ts:139, `test.skip(process.env.XENON_E2E_PRODUCTION === "1", "hydration mismatch is only reported in dev");`. Proof test: the test itself. With page.tsx reverted to main, dev run fails and production run shows `1 skipped` (not `1 passed`). Do not add a dev-only console-message assertion: that adds a rule on React internals.

For the fixer: the one line above, nothing else.
For the user: nothing.
For the PR's open findings: none. The "Consider" items (r2 helper, comment wording, regex comment) are not must-fix and are not ruled here.
Dismissed: none.
