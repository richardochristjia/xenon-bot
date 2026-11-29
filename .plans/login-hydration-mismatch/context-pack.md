# Context pack

BASE: main (merge base 2493a17)
CHANGED: 2 source files, +10/-1 (plus plan-folder docs under `.plans/login-hydration-mismatch/`, not reviewed)

## What this change does
`at()` in the login page's `Orbits` decoration now rounds `left`/`top` to 2 decimals. This removes React's dev-only "didn't match" hydration warning on `/login`. A new e2e test asserts the warning is absent.

## Files
- `src/app/login/page.tsx:21` — login page; `at(r, deg)` returns orbit coordinates that `Orbits` spreads into inline `left`/`top` styles of `.electron` and `.rider` elements. Rounding added here, plus a comment at line 21.
- `e2e/app.spec.ts:139` — Playwright suite; new test "Login page hydrates without a mismatch warning", next to the other `/login` tests.

## API contracts
- None crossed. `/login` is reachable signed out. No endpoint or type changes.

## Test entry points
- `npm test` — vitest run (`tests/*.test.ts`). None cover `src/app/login/page.tsx`.
- `npm run e2e` — playwright test (`e2e/app.spec.ts`). Covers the change: `npx playwright test -g "hydrates"`.
- `npm run lint` — `tsc --noEmit`.
- Config: `playwright.config.ts:4-9` starts `npm run dev` on port 4600 (`XENON_E2E_PRODUCTION=1` uses `npm run start`) with `reuseExistingServer: false`. React reports attribute mismatches only in dev.
- Port 4600 is held by a stray dev server (pid 64661, started before the run) that this run cannot stop. `npm run e2e` cannot start its own server in the repo, and `tests/ac-server.test.ts` fails in-repo on the Next dev lock (`.plans/login-hydration-mismatch/risks.md:1`). Use the scratch-copy script, which runs on port 4601: `/private/tmp/claude-501/-Users-167560-KEVIN-Development-CLI-xenon-bot/f6e3dee6-fb50-44f8-ac49-751b9268582e/scratchpad/run-e2e.sh`. The recorded result there is e2e 36/36 and ac-server 5/5.

## Repo review skill/agent
- None. `.agents/` holds only `RECORD.md`. No `.claude/`, `.cursor/` or `.github/`, and no `SKILL.md` or agents directory outside `node_modules`.

## Acceptance criteria
1. Loading `/login` in dev Chromium logs no hydration-mismatch warning. Checked by the new e2e test.
2. Existing e2e tests (`npm run e2e`) and unit tests (`npm test`) pass.
3. The rounded coordinates match between Node and Chromium for all 118 electron and rider values, and every value survives the browser style round trip unchanged. manual: checked with a throwaway Playwright script outside the repo, not part of automated verification.

## Do not re-derive
- Cause 1 is confirmed: Chromium keeps style lengths to 6 significant digits, so raw floats read back differently (`plan.md` Problem). The largest coordinate is 1200, so 2 decimals fits in 6 significant digits.
- Cause 2 is unconfirmed: Node and Chromium differ in the last float digits on 4 of 118 values. Rounding absorbs it.
- Rejected on purpose: `suppressHydrationWarning`, a client-only mount gate, a hard-coded position table (`plan.md` Dialectical Outcomes).
- Out of scope and still failing: the dev-only font error (`/__nextjs_font/geist-latin.woff2` returns HTML). The test therefore matches only `/didn't match|hydration-mismatch/`, not all console errors.
- The `Avatar` `transform: scale(...)` strings are deterministic and were left alone.
- Tier L comes only from the sensitive path `src/app/login/`. No auth logic changed.

## Diff
```diff
diff --git a/e2e/app.spec.ts b/e2e/app.spec.ts
@@ -136,6 +136,13 @@ test("Removed notice shows on /login?reason=removed only", async ({ page }) => {
   await expect(page.locator(".banner.warn")).toHaveCount(0);
 });
 
+test("Login page hydrates without a mismatch warning", async ({ page }) => {
+  const texts: string[] = [];
+  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") texts.push(m.text()); });
+  await page.goto("/login", { waitUntil: "networkidle" });
+  expect(texts.filter((t) => /didn't match|hydration-mismatch/.test(t))).toEqual([]);
+});
+
 test("An open tab whose member was removed lands on the removed notice", async ({ page }) => {
diff --git a/src/app/login/page.tsx b/src/app/login/page.tsx
@@ -18,7 +18,8 @@
-const at = (r: number, deg: number) => ({ left: r + r * Math.sin((deg * Math.PI) / 180), top: r - r * Math.cos((deg * Math.PI) / 180) });
+// Round to 2 decimals: browsers keep style lengths to 6 significant digits and Node/browser floats can differ in the last digits, so raw values trip hydration.
+const at = (r: number, deg: number) => ({ left: Math.round((r + r * Math.sin((deg * Math.PI) / 180)) * 100) / 100, top: Math.round((r - r * Math.cos((deg * Math.PI) / 180)) * 100) / 100 });
```
