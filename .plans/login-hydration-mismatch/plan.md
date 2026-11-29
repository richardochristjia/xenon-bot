# Login page hydration mismatch

Tier L. The planner estimated S (one file, no auth logic, no visible change). `tier.mjs` raised it to L because the path `src/app/login/` is on its sensitive-path list. The change itself does not touch authentication.

## Problem

Loading `/login` in a dev build logs React's "A tree hydrated but some attributes of the server rendered HTML didn't match the client properties" warning. The diff points at the inline `style` of the `.electron` dots in the `Orbits` decoration.

`Orbits` (`src/app/login/page.tsx`) places every electron and every avatar rider with `at(r, deg)`. That function returns raw `sin`/`cos` floats such as `111.41097181496293`. React writes those into `left`/`top` inline styles. Two effects follow:

1. **Browser precision normalization (confirmed).** Chromium stores style lengths to 6 significant digits, so `111.41097181496293px` reads back as `"111.411px"`. React compares the client prop with that DOM value and reports a mismatch even though the server and client computed the same number. A probe found that 105 of 108 electron coordinates fail this round trip.
2. **Server/client float divergence (observed, cause unconfirmed).** Node and Chromium sometimes compute different last digits. For example, the server HTML has `left:12.396257299737954px` and the client computes `12.396257299737897`. A probe found 4 of 118 coordinates (electrons plus riders) differ.

Severity: React does not patch attributes and does not re-render on an attribute mismatch. The offsets are sub-pixel, so there is no user-visible effect. The warning is dev-console noise that hides real hydration problems.

## Solution

Round both coordinates returned by `at()` to 2 decimals. Every electron and rider goes through `at()`, so this one change covers all of them. The largest coordinate is 1200 (2 × the 600 radius), so a 2-decimal value has at most 6 significant digits, which survives Chromium's style round trip unchanged. Rounding also absorbs the last-digit divergence between Node and Chromium.

## Phases

### 1. Build: round the orbit coordinates
- In `src/app/login/page.tsx`, change `at()` so `left` and `top` are each `Math.round(x * 100) / 100`.
- Add one short comment explaining why: the browser normalizes style lengths to 6 significant digits, and Node and the browser can differ in the last float digits.
- Change nothing else in the file.

### 2. Test: regression test for the hydration warning
- In `e2e/app.spec.ts`, add a test that collects `console` messages of type `error` and `warning` and loads `/login` with `waitUntil: "networkidle"`. It asserts that no message contains `didn't match` or `hydration-mismatch`.
- Ignore the unrelated font error (`Failed to decode downloaded font`, `OTS parsing error`). Match only the hydration texts above, not every error.
- The e2e harness runs `npm run dev` unless `XENON_E2E_PRODUCTION=1` (`playwright.config.ts`). React only reports attribute mismatches in dev, so the test is meaningful in the default mode.

## Acceptance Criteria

1. Loading `/login` in dev Chromium logs no hydration-mismatch warning. Checked by the new e2e test.
2. Existing e2e tests (`npm run e2e`) and unit tests (`npm test`) pass.
3. The rounded coordinates match between Node and Chromium for all 118 electron and rider values, and every value survives the browser style round trip unchanged. Checked with a throwaway Playwright script run from outside the repo, or deleted after use.

## Dialectical Outcomes (Why)

- **Round in `at()` (chosen)**: one line, fixes both effects, and keeps the decoration server-rendered.
- **Rejected: `suppressHydrationWarning` on each dot.** It hides the warning but leaves the mismatched attributes in place. It also only suppresses one level deep.
- **Rejected: render `Orbits` only on the client (mount gate).** It loses the SSR markup and makes the decoration pop in after hydration.
- **Rejected: a hard-coded table of precomputed positions.** It means more code for the same result, and it drifts if the radii or electron counts change.
- A web search found no precedent specific to float precision in inline styles. The fix rests on the probes in the Problem section.

## Relevant Files (Where)

- `src/app/login/page.tsx`: the `at()` helper (line ~20).
- `e2e/app.spec.ts`: the new regression test, next to the existing `/login` tests (lines ~85–140).

## Key Code Context (What)

Current helper, `src/app/login/page.tsx:20`:

```ts
const at = (r: number, deg: number) => ({ left: r + r * Math.sin((deg * Math.PI) / 180), top: r - r * Math.cos((deg * Math.PI) / 180) });
```

Its callers inside `Orbits` spread the result into inline styles:

```tsx
<i key={key} className={lit ? "electron lit" : "electron"} style={{ left: p.left, top: p.top, ... }} />
<span key={d.agent} className="rider" style={{ left: p.left, top: p.top }}>
```

The existing e2e pattern for `/login` (`e2e/app.spec.ts`): tests call `await page.goto("/login")` directly with no login. `/login` is reachable while signed out.

## Implementation Algorithm (How)

1. `at(r, deg)` computes `x = r + r·sin(deg°)` and `y = r − r·cos(deg°)`, then returns `{ left: round2(x), top: round2(y) }` with `round2(v) = Math.round(v * 100) / 100`. Inline the rounding. Add no new exported helper.
2. e2e: register `page.on("console")` before `goto`, collect texts, then `goto("/login")`, wait for network idle, and assert that none of the collected texts matches `/didn't match|hydration-mismatch/`.

## Anti-Goals (Out of Scope)

- The dev-only font error (`/__nextjs_font/geist-latin.woff2` returns HTML, likely from the signed-out gate). It touches auth routing and is a separate change.
- Any change to the login form, auth flow, `Avatar`, `Shell` or `XenonProvider`.
- Firefox and WebKit verification (their Playwright browsers are not installed).
- Restyling or retiming the orbit animation.

## Edge Cases & Gotchas

- A value sitting exactly on a rounding boundary (`x.xx5`) could still round differently on the server and the client. The probability is around 1e-13, so ignore it.
- The `Avatar` `transform: scale(${size / 96})` strings are deterministic division and showed no mismatch. Do not touch them.
- The hydration warning prints only the first few mismatched nodes, so verify by assertion, not by reading the diff.
- Do not assert "no console errors at all": the font error fires on every load in dev and would make the test fail for an unrelated reason.

## Navigation Anchors

- `at` and `Orbits` in `src/app/login/page.tsx`.
- The `/login` tests in `e2e/app.spec.ts`.

## Dependency Mappings

- No new dependencies. Uses the already-installed `@playwright/test`.

## Test Strategies

- Phase 1: covered by the Phase 2 e2e test. Optionally rerun the probe script (Node vs Chromium rounded values, plus the browser round trip) from the scratchpad. It must not stay in the repo.
- Phase 2: run `npx playwright test -g "hydration"` before the Phase 1 change to see it fail, then after it to see it pass. Then run the full `npm run e2e` and `npm test`.

## Review note (interrogate)
One review finding (test is vacuous in production mode) is recorded in review.md and risks.md; it was fixed by the divergence below.

## Divergences from the plan (spec check)
- Phase 1 said to inline the rounding and add no helper. The built code has a small non-exported `r2` helper and a two-line comment in `src/app/login/page.tsx` (48c9c28). Same output: `Math.round(v * 100) / 100` on both coordinates.
- Phase 2 did not mention a skip. The new test now calls `test.skip` when `XENON_E2E_PRODUCTION=1` (3a03adc), because React reports this mismatch only in dev and the test would pass without the fix there.
- AC3 was checked once by a throwaway probe against the first version of `at()`. The later `r2` refactor computes the same values (checked in Node during the spec check); the Chromium round trip was not rerun.
