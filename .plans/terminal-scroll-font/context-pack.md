# Context pack

BASE: main (merge base 1f22d50)
CHANGED: 6 source files (plus plan files under `.plans/terminal-scroll-font/`, not in the diff below), +22/-5

## What this change does
Runs every session's Claude in its inline renderer (`tui: "default"` in the per-session settings file) so xterm keeps its own scrollback and scrolls locally instead of sending wheel events to the pty. Shrinks the terminal font, raises xterm scrollback to 10000, and makes the Sessions page height follow the viewport so the page does not scroll.

## Files
- `src/server/hooks.ts:9-15` — `writeSettings` writes `<sid>.settings.json` (mode 0o600); now adds `tui: "default"` next to `hooks`
- `src/components/Terminal.tsx:15` — xterm options: `fontSize: 12`, `lineHeight: 1.0`, `scrollback: 10000`
- `src/app/globals.css:197,199` — `.panes` gets `height: calc(100dvh - 204px); min-height: 360px`; `.pane` gets `min-height: 0`; `.termwrap` drops `min-height: 760px`, gets `flex: 1; min-height: 0`
- `tests/sessions.test.ts:100` — approve-flow test asserts `settings.tui === "default"` on the file passed via `--settings`
- `e2e/app.spec.ts:127-140` — new Playwright test at 1440x900: no page scroll, row height <= 17px, split-view check (skipped if the Split button is disabled)
- `.agents/RECORD.md:68` — one new (sessions) record line: inline renderer, never fullscreen

## API contracts
- `--settings <path>` CLI flag: set in `src/server/runner.ts:46-47` for resume and fresh starts; path comes from `src/server/sessions.ts:115`. Settings file shape (`tui`, `hooks`) is built only in `src/server/hooks.ts:14`; no declared type.
- `/ws/terminal/:sid` WebSocket: client at `src/components/Terminal.tsx:23`, server replay at `src/server/sessions.ts:196`. Unchanged; carries raw pty data both ways.
- Runner prefill waits for `\x1b[?2004h` (`src/server/runner.ts:39`). Unchanged; plan states inline mode still sends it.

## Test entry points
- `tests/sessions.test.ts` — `npx vitest run tests/sessions.test.ts` (all: `npm test`)
- `e2e/app.spec.ts` — `npx playwright test e2e/app.spec.ts` (all: `npm run e2e`)
- Lint: `npm run lint` (`tsc --noEmit`)
- Run e2e against the fixture server: `npm run e2e` reuses any server already on port 4600, so stop the real dev server first (`risks.md`).

## Acceptance criteria
1. The file `writeSettings` writes parses as JSON with `tui === "default"`, and its `hooks` object is unchanged. Check: unit test.
2. At a 1440x900 viewport the Sessions page has no page scroll: `document.documentElement.scrollHeight <= innerHeight`. Check: e2e.
3. A rendered terminal row is at most 15px tall (12px x 1.2 = 14.4px). Check: e2e measures a row inside `.xterm-rows`. (Divergence: implemented as 17px at `lineHeight: 1.0`; see plan.md "Divergence notes".)
4. In split view at 1440x900, both panes are visible and the page does not scroll. Check: e2e, only if the e2e fixture has two or more sessions. Otherwise skip it and say so.
5. The existing e2e check that `.xterm` is visible still passes.
6. `npm run lint`, `npm test` and `npm run e2e` pass.
7. manual: Start a new session. Trackpad and mouse-wheel scrolling move through history immediately, with no lag. (needs a real Claude session)
8. manual: Run a long tool call, then scroll back. History has no blank or duplicated blocks, and no heavy flicker while output streams. (needs a real Claude session)
9. manual: Refresh the page during a running session. History comes back and can be scrolled.
10. manual: A new session still shows `/forge` and the brief typed in the input, not sent.
11. manual: Restart or resume a session that started before this change. It now runs inline, with no alternate screen.

## Do not re-derive
- Cause of the lag: fullscreen Claude uses the alternate screen and mouse tracking, so xterm has no scrollback and each wheel tick round-trips over the WebSocket. `tui: "default"` is the fix; user `~/.claude` settings are untouched because `--settings` wins (`plan.md` Problem/Solution).
- Plan said `lineHeight: 1.2` and rows <= 15px; xterm rounds the glyph height up (16px at 12px), so the shipped values are `lineHeight: 1.0` and a 17px e2e limit (`plan.md` Divergence notes).
- Layout deviates from the plan: height is on `.panes` (`globals.css:197`), not `.termwrap`, so split view's pane header fits in the same height.
- Already-running sessions keep fullscreen until restart or resume; expected.
- Known, accepted: the 204px offset assumes header, tabs and ticket bar; the failed-session banner may scroll the page slightly. The 17px row limit depends on the installed font (`risks.md`).
- Not probed: inline renderer under long streaming output (flicker, blank or duplicated scrollback). Fallback is a follow-up, not this change.
- Out of scope: app-wide fonts, `src/server/runner.ts` prefill logic.

## Diff
```diff
diff --git a/.agents/RECORD.md b/.agents/RECORD.md
index 4288622..ea1fe9c 100644
--- a/.agents/RECORD.md
+++ b/.agents/RECORD.md
@@ -65,3 +65,4 @@ Entries are added or amended **only with human approval**.
 - (draft) Xenon shows draft failures immediately and keeps them in Notifications.
 - (draft) The draft agent returns a plain-text brief that maps the ticket to the relevant code and never names a skill.
 - (sessions) A new session starts with `/forge` and the drafted brief typed into Claude's input but not sent, so the human starts planning by submitting it.
+- (sessions) Sessions run Claude with its inline terminal renderer, never fullscreen, so the browser terminal keeps its own scrollback.
diff --git a/e2e/app.spec.ts b/e2e/app.spec.ts
index 3aa29a7..afd3ebf 100644
--- a/e2e/app.spec.ts
+++ b/e2e/app.spec.ts
@@ -124,6 +124,21 @@ test("Session screen", async ({ page }) => {
   await axe(page);
 });
 
+test("Sessions page fits a 1440x900 window and uses small terminal rows", async ({ page }) => {
+  await page.setViewportSize({ width: 1440, height: 900 });
+  await login(page);
+  await page.goto("/sessions/FRONTENDWO-13");
+  await expect(page.locator(".xterm").first()).toBeVisible();
+  const noScroll = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
+  expect(await noScroll()).toBe(true);
+  await expect.poll(() => page.locator(".xterm-rows > div").first().evaluate((e) => e.getBoundingClientRect().height)).toBeLessThanOrEqual(17); // xterm rounds the font's glyph height (16px at 12px) up, so 15px is out of reach
+  const split = page.getByRole("button", { name: /Split view/ });
+  if (await split.isDisabled()) return; // split view needs two sessions in the fixture
+  await split.click();
+  await expect(page.locator(".pane:not([hidden]) .xterm")).toHaveCount(2);
+  expect(await noScroll()).toBe(true);
+});
+
 test("Settings screen", async ({ page }) => {
   await login(page);
   await page.goto("/settings");
diff --git a/src/app/globals.css b/src/app/globals.css
index 5d1ba47..f2dc277 100644
--- a/src/app/globals.css
+++ b/src/app/globals.css
@@ -194,9 +194,9 @@ select, .search { height: 28px; border-radius: 6px; border: 1px solid var(--bord
 .tab.sel { background: var(--bg); box-shadow: inset 0 2px 0 var(--amber); }
 .ticketbar { display: flex; align-items: center; gap: 10px; padding: 8px 32px; border-bottom: 1px solid var(--border); }
 .sessgrid { display: flex; align-items: flex-start; gap: 16px; padding: 16px 32px 32px; }
-.panes { position: relative; flex: 1; min-width: 0; display: flex; gap: 12px; } .pane { flex: 1; min-width: 0; display: flex; flex-direction: column; } .pane[hidden] { display: none; }
+.panes { position: relative; flex: 1; min-width: 0; display: flex; gap: 12px; height: calc(100dvh - 204px); min-height: 360px; } .pane { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; } .pane[hidden] { display: none; }
 .panehead { padding: 4px 10px; background: var(--surface); border: 1px solid var(--border); border-bottom: 0; border-radius: 8px 8px 0 0; font-size: 11.5px; }
-.termwrap { position: relative; display: flex; flex-direction: column; min-height: 760px; background: #07090C; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; } .termwrap[hidden] { display: none; }
+.termwrap { position: relative; display: flex; flex: 1; min-height: 0; flex-direction: column; background: #07090C; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; } .termwrap[hidden] { display: none; }
 .termbar { display: flex; justify-content: space-between; padding: 6px 12px; color: #7D8794; font-size: 11.5px; border-bottom: 1px solid #1E242C; }
 .term { flex: 1; min-height: 0; padding: 8px 12px; } .term .xterm { height: 100%; }
 .termnote, .termend { position: absolute; left: 50%; top: 56px; transform: translateX(-50%); padding: 6px 12px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border-control); font-size: 12px; z-index: 5; }
diff --git a/src/components/Terminal.tsx b/src/components/Terminal.tsx
index 4ef647d..450cdcc 100644
--- a/src/components/Terminal.tsx
+++ b/src/components/Terminal.tsx
@@ -12,7 +12,7 @@ export function Terminal({ sid, live, visible, focusKey }: { sid: string; live:
     (async () => {
       const [{ Terminal: XTerm }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
       if (closed || !box.current) return;
-      t = new XTerm({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 13, lineHeight: 1.6, cursorBlink: true, theme: { background: "#07090C", foreground: "#C9D1DB" } });
+      t = new XTerm({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 12, lineHeight: 1.0, scrollback: 10000, cursorBlink: true, theme: { background: "#07090C", foreground: "#C9D1DB" } });
       const f = new FitAddon();
       t.loadAddon(f); t.open(box.current); term.current = t;
       const send = (m: string) => ws?.readyState === WebSocket.OPEN && ws.send(m);
diff --git a/src/server/hooks.ts b/src/server/hooks.ts
index 24ab685..0a1fbd2 100644
--- a/src/server/hooks.ts
+++ b/src/server/hooks.ts
@@ -6,12 +6,12 @@ import type { EventBus } from "./events.ts";
 
 const EVENTS = ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "Notification", "SessionEnd"];
 
-/** Writes the per-session `--settings` file: 6 command hooks that POST their stdin JSON back to us. */
+/** Writes the per-session `--settings` file: `tui: default` (inline renderer, so xterm keeps scrollback) and 6 command hooks that POST their stdin JSON back to us. */
 export function writeSettings(dir: string, sid: string, token: string, port: number): string {
   mkdirSync(dir, { recursive: true });
   const command = `curl -s -m 2 -X POST -H 'X-Hook-Token: ${token}' --data-binary @- http://127.0.0.1:${port}/internal/hooks/${sid} >/dev/null 2>&1 || true`;
   const path = join(dir, `${sid}.settings.json`);
-  writeFileSync(path, JSON.stringify({ hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: "command", command }] }]])) }), { mode: 0o600 });
+  writeFileSync(path, JSON.stringify({ tui: "default", hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: "command", command }] }]])) }), { mode: 0o600 });
   return path;
 }
 
diff --git a/tests/sessions.test.ts b/tests/sessions.test.ts
index 343a17b..13b4656 100644
--- a/tests/sessions.test.ts
+++ b/tests/sessions.test.ts
@@ -97,6 +97,7 @@ describe("approve flow", () => {
     expect(args.slice(0, 2)).toEqual(["--session-id", r.body.sessionId]);
     expect(args.slice(4)).toEqual(["--model", "opus", "-n", "FRONTENDWO-1"]); // no prompt in argv (AC4)
     const settings = JSON.parse(readFileSync(args[3], "utf8"));
+    expect(settings.tui).toBe("default"); // inline renderer: xterm keeps its own scrollback
     expect(Object.keys(settings.hooks)).toEqual(["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "Notification", "SessionEnd"]);
     expect(opts.env).toEqual({ TERM: "xterm-256color", PATH: "/bin", HOME: "/h", GITEA_TOKEN: "g" });
   });
```
