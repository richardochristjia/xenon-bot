# Context pack

BASE: d80a943 (merge base with `main`; HEAD 3852437)
CHANGED: 5 source files, +24/-24 (value-only; `.plans/` files excluded from the diff)

## What this change does
Lifts dark-theme surfaces, borders, muted text and tinted fills so cards stand out from the page (was 1.03:1). It applies an approved old-to-new hex map (`plan.md` "The map") in one pass per file. Light theme and accent/status/agent colours are untouched.

## Files
- `src/app/globals.css` — dark token block `:1-13` plus hard-coded hex at `.logo` :37, `.chip` :82, `.btn.strong` :150, `.timeline li i` :171, `.termwrap` :185, `.termbar` :186
- `src/app/home.css` — dark `.home-shell` vars `:2-7`; light override block `:9-14` unchanged
- `src/components/Terminal.tsx` — xterm `theme.background` :15, must match `.termwrap`
- `src/components/Avatar.tsx` — `TILE` :23 (badge ring and Neon gap punch-out, matches `--home-stage`); `zz` colour :111
- `src/components/ui.tsx` — `PROJECT_COLORS` bg for NHCS_Frontend :6 and Athenix_Frontend :7; `NEUTRAL` :11

## API contracts
None crossed. CSS custom properties and inline hex only; no endpoint, type or prop shape changes.

## Test entry points
- No test covers these files directly (value-only change).
- `e2e/app.spec.ts` — axe wcag2a/wcag2aa scans per page, includes `color-contrast`: `npm run e2e`
- `tests/*.test.ts` — unit, unaffected: `npm test`
- Types: `npm run lint` (`tsc --noEmit`, package.json:13)

## Acceptance criteria
1. Every map key is replaced in the 5 files. Check: grep for the map's keys in the 5 files returns 0 hits, except `#3A4350`, which is also a new value.
2. Light theme unchanged. Check: `git diff` shows no change inside `:root[data-theme="light"]` in `globals.css` or inside the light block in `home.css`.
3. `npm run lint` passes.
4. `npm test` passes.
5. `npm run e2e` passes, including the axe WCAG 2 A/AA scans, which include `color-contrast`.
6. manual: on the real server in dark mode, open Agents, Queue, a ticket and a session; cards read as distinct from the page and borders are visible. (outside automated verification)

## Do not re-derive
- Single pass matters: `#3A4350` is both a map key (to `#4A5464`) and a target. Only `globals.css:10` (`--track-future`) and the new values hold it now; `.timeline li i` (:171) correctly became `#4A5464`. Re-grep of all map keys over `src/` returned 0 hits.
- Light-theme blocks do not appear as changed lines in the diff (the `home.css` light selector shows only as context).
- Known leaks, out of scope: hard-coded dark hex in `.logo`, `.chip`, `.btn.strong`, `.termbar`, Avatar `TILE`, ui `NEUTRAL` is used in both themes, as before. Converting to tokens is a follow-up.
- Not in the map, left as is: `.chip` text `#AEB7C2`, `#4A1E1E`, `#2C4566`, `#0F1B33`, accent/status colours.
- Verification state (`run-state.md`, `tier.md`): lint clean; `npm test` has 1 failure, `tests/ac-server.test.ts`, also on baseline (dev server holds `.next/dev` lock); `npm run e2e` NOT run (port 4600 held by a dev server); manual check not done.

## Diff
```diff
diff --git a/src/app/globals.css b/src/app/globals.css
--- a/src/app/globals.css
+++ b/src/app/globals.css
@@ -1,13 +1,13 @@
 :root, :root[data-theme="dark"] {
-  --bg: #0E1116; --rail: #0A0D11; --surface: #11151B; --surface2: #151A21; --inset: #0B0E12; --control: #1B2230;
-  --border: #1E242C; --border-control: #2C343F; --text: #E6EAF0; --text2: #C2CAD4; --muted: #8B95A3; --faint: #7D8794;
+  --bg: #161A21; --rail: #12161C; --surface: #1E242D; --surface2: #262D38; --inset: #12161D; --control: #2A3342;
+  --border: #2F3742; --border-control: #3C4553; --text: #E6EAF0; --text2: #C2CAD4; --muted: #9CA6B3; --faint: #939DAA;
   --link: #9CC2FF; --link-hover: #C7DCFF;
-  --amber: #F5A524; --amber-bg: #2A2110; --amber-border: #5C4A1E; --amber-text: #F7C46A; --amber-btn: #F5A524;
-  --run: #5B9DFF; --run-bg: #152742; --run-text: #9CC2FF;
+  --amber: #F5A524; --amber-bg: #352A14; --amber-border: #5C4A1E; --amber-text: #F7C46A; --amber-btn: #F5A524;
+  --run: #5B9DFF; --run-bg: #1D3354; --run-text: #9CC2FF;
   --ok: #3FB27F; --ok-bg: #1C3B2C; --ok-text: #9BE3BF;
-  --bad: #F0605D; --bad-bg: #2A1515; --bad-border: #5A2626; --bad-text: #FFB4B2;
-  --warn-bg: #221F0C; --warn-border: #4D4515; --warn-text: #EAD776;
-  --track-done: #56657A; --track-future: #262D37; --gate-ring: #6B5423;
+  --bad: #F0605D; --bad-bg: #3F2121; --bad-border: #5A2626; --bad-text: #FFB4B2;
+  --warn-bg: #2E2814; --warn-border: #4D4515; --warn-text: #EAD776;
+  --track-done: #66758A; --track-future: #3A4350; --gate-ring: #6B5423;
   --shadow: 0 16px 40px rgba(0,0,0,.45);
   --sans: Inter, system-ui, sans-serif; --mono: "JetBrains Mono", ui-monospace, monospace;
 }
@@ -34,7 +34,7 @@ kbd { font: 500 10.5px var(--mono); padding: 1px 5px; border: 1px solid var(--bo
 .app { display: flex; min-height: 100vh; }
 .main { flex: 1; min-width: 0; }
 .rail { flex: 0 0 64px; position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 14px 0; background: var(--rail); border-right: 1px solid var(--border); }
-.logo { width: 44px; height: 44px; border-radius: 10px; background: #12171F; display: flex; align-items: center; justify-content: center; margin-bottom: 10px; }
+.logo { width: 44px; height: 44px; border-radius: 10px; background: #1E242D; display: flex; align-items: center; justify-content: center; margin-bottom: 10px; }
 .railitem { position: relative; width: 48px; height: 48px; border-radius: 8px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; color: var(--muted); font: 10px var(--sans); background: none; border: 0; cursor: pointer; }
 .railitem:hover { color: var(--text); }
 .railitem[aria-current="page"] { background: var(--control); color: var(--text); }
@@ -79,7 +79,7 @@ kbd { font: 500 10.5px var(--mono); padding: 1px 5px; border: 1px solid var(--bo
 .track i.gate { width: 14px; } .track i.done { background: var(--track-done); } .track i.future.gate { box-shadow: inset 0 0 0 1px var(--gate-ring); }
 .track i.cur.waiting { background: var(--amber); } .track i.cur.running { background: var(--run); } .track i.cur.success { background: var(--ok); } .track i.cur.failure { background: var(--bad); } .track i.cur.neutral { background: var(--muted); }
 .mlabel { font-size: 12px; font-weight: 500; } .mlabel.waiting { color: var(--amber-text); } .mlabel.running { color: var(--run-text); } .mlabel.success { color: var(--ok-text); } .mlabel.failure { color: var(--bad-text); } .mlabel.neutral { color: var(--text2); }
-.chip { display: inline-flex; align-items: center; gap: 6px; padding: 1px 8px; border-radius: 10px; font-size: 11.5px; background: #1E242C; color: #AEB7C2; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
+.chip { display: inline-flex; align-items: center; gap: 6px; padding: 1px 8px; border-radius: 10px; font-size: 11.5px; background: #2F3742; color: #AEB7C2; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
 .chip .dot, .chip .diamond { margin: 0; flex: none; }
 .chip.working { background: var(--run-bg); color: var(--run-text); } .chip.working .dot { background: var(--run); }
 .chip.waiting { background: var(--amber-bg); color: var(--amber-text); }
@@ -147,7 +147,7 @@ select, .search { height: 28px; border-radius: 6px; border: 1px solid var(--bord
 .sk { background: linear-gradient(90deg, var(--surface) 0%, var(--control) 50%, var(--surface) 100%); background-size: 480px 100%; animation: shimmer 1.4s linear infinite; border-radius: 4px; }
 @keyframes shimmer { 0% { background-position: -240px 0 } 100% { background-position: 240px 0 } }
 @media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
-.btn.strong { background: #E6EAF0; color: #0E1116; border-color: #E6EAF0; font-weight: 700; }
+.btn.strong { background: #E6EAF0; color: #161A21; border-color: #E6EAF0; font-weight: 700; }
 .scrim { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; }
 .sheet { width: min(520px, 92vw); max-height: 86vh; overflow: auto; background: var(--surface2); border: 1px solid var(--border-control); border-radius: 12px; box-shadow: var(--shadow); }
 .kv { display: grid; grid-template-columns: 110px 1fr; gap: 6px 10px; margin: 0; } .kv dt { color: var(--muted); } .kv dd { margin: 0; min-width: 0; }
@@ -168,7 +168,7 @@ select, .search { height: 28px; border-radius: 6px; border: 1px solid var(--bord
 .warnbox { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-text); }
 .timeline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
 .timeline li { display: flex; align-items: center; gap: 8px; color: var(--faint); }
-.timeline li i { width: 10px; height: 10px; border: 1.5px solid #3A4350; box-sizing: border-box; border-radius: 5px; }
+.timeline li i { width: 10px; height: 10px; border: 1.5px solid #4A5464; box-sizing: border-box; border-radius: 5px; }
 .timeline li.done { color: var(--text2); } .timeline li.done i { background: var(--track-done); border-color: var(--track-done); }
 .timeline li.cur { font-weight: 600; color: var(--text); } .timeline li.cur i { border-radius: 2px; transform: rotate(45deg); background: var(--run); border-color: var(--run); }
 .timeline li.cur.waiting { color: var(--amber-text); } .timeline li.cur.waiting i { background: var(--amber); border-color: var(--amber); }
@@ -182,8 +182,8 @@ select, .search { height: 28px; border-radius: 6px; border: 1px solid var(--bord
 .sessgrid { display: flex; align-items: flex-start; gap: 16px; padding: 16px 32px 32px; }
 .panes { position: relative; flex: 1; min-width: 0; display: flex; gap: 12px; height: calc(100dvh - 204px); min-height: 360px; } .pane { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; } .pane[hidden] { display: none; }
 .panehead { padding: 4px 10px; background: var(--surface); border: 1px solid var(--border); border-bottom: 0; border-radius: 8px 8px 0 0; font-size: 11.5px; }
-.termwrap { position: relative; display: flex; flex: 1; min-height: 0; flex-direction: column; background: #07090C; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; } .termwrap[hidden] { display: none; }
-.termbar { display: flex; justify-content: space-between; padding: 6px 12px; color: #7D8794; font-size: 11.5px; border-bottom: 1px solid #1E242C; }
+.termwrap { position: relative; display: flex; flex: 1; min-height: 0; flex-direction: column; background: #0D1015; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; } .termwrap[hidden] { display: none; }
+.termbar { display: flex; justify-content: space-between; padding: 6px 12px; color: #939DAA; font-size: 11.5px; border-bottom: 1px solid #2F3742; }
 .term { flex: 1; min-height: 0; padding: 8px 12px; } .term .xterm { height: 100%; }
 .termnote, .termend { position: absolute; left: 50%; top: 56px; transform: translateX(-50%); padding: 6px 12px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border-control); font-size: 12px; z-index: 5; }
 .termend { position: static; transform: none; margin: 8px; color: var(--muted); }
diff --git a/src/app/home.css b/src/app/home.css
--- a/src/app/home.css
+++ b/src/app/home.css
@@ -1,10 +1,10 @@
 .home-shell {
-  --home-stage: #0f1318;
-  --home-wait: #17140e;
-  --home-host: #101828;
-  --home-peek: #131820;
+  --home-stage: #141920;
+  --home-wait: #2A2418;
+  --home-host: #1A2436;
+  --home-peek: #1E242D;
   --home-hex: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
-  --home-accent: #3a4350;
+  --home-accent: #4A5464;
 }
 :root[data-theme="light"] .home-shell {
   --home-stage: #f9f8f5;
diff --git a/src/components/Avatar.tsx b/src/components/Avatar.tsx
--- a/src/components/Avatar.tsx
+++ b/src/components/Avatar.tsx
@@ -20,7 +20,7 @@ const css = (s: string): CSSProperties =>
     return [d.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase()), d.slice(i + 1).trim()];
   })) as CSSProperties;
 
-const TILE = "#0F1318";
+const TILE = "#141920";
 const EP: Record<AgentId, number[]> = { he: [35, 31, 52, 31], ne: [32, 34, 54, 34], ar: [35, 28, 52, 28], kr: [34, 30, 53, 30], xe: [36, 28, 51, 28], rn: [34, 42, 53, 42] };
 const DELAY: Record<AgentId, number> = { he: 0, ne: 1.1, ar: 2.3, kr: 0.6, xe: 1.7, rn: 2.9 };
 
@@ -108,7 +108,7 @@ export function Avatar({ agent, status = "static", size = 96 }: { agent: AgentId
         {status === "waiting" && (
           <span style={css(`${A}left: 68px; top: 0px; width: 28px; height: 28px; border-radius: 14px; background: #F5A524; border: 3px solid ${TILE}; box-sizing: border-box; display: flex; align-items: center; justify-content: center; font-family: Inter, sans-serif; font-weight: 800; font-size: 15px; color: #1A1204`)}>!</span>
         )}
-        {sleep && <span className="zz" style={css(`${A}left: 76px; top: 0px; font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 18px; color: #8B95A3`)}>z</span>}
+        {sleep && <span className="zz" style={css(`${A}left: 76px; top: 0px; font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 18px; color: #9CA6B3`)}>z</span>}
       </span>
     </span>
   );
diff --git a/src/components/Terminal.tsx b/src/components/Terminal.tsx
--- a/src/components/Terminal.tsx
+++ b/src/components/Terminal.tsx
@@ -12,7 +12,7 @@ export function Terminal({ sid, live, visible, focusKey }: { sid: string; live:
     (async () => {
       const [{ Terminal: XTerm }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
       if (closed || !box.current) return;
-      t = new XTerm({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 12, lineHeight: 1.0, scrollback: 10000, cursorBlink: true, theme: { background: "#07090C", foreground: "#C9D1DB" } });
+      t = new XTerm({ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: 12, lineHeight: 1.0, scrollback: 10000, cursorBlink: true, theme: { background: "#0D1015", foreground: "#C9D1DB" } });
       const f = new FitAddon();
       t.loadAddon(f); t.open(box.current); term.current = t;
       const send = (m: string) => ws?.readyState === WebSocket.OPEN && ws.send(m);
diff --git a/src/components/ui.tsx b/src/components/ui.tsx
--- a/src/components/ui.tsx
+++ b/src/components/ui.tsx
@@ -3,12 +3,12 @@ import type { Session, Ticket } from "@/lib/store";
 
 export const PROJECT_COLORS: Record<string, { dot: string; bg: string; fg: string; stack: string }> = {
   NHCS_ESS_MSS: { dot: "#2DD4BF", bg: "#123B37", fg: "#7DEBDB", stack: "React + Vite" },
-  NHCS_Frontend: { dot: "#A78BFA", bg: "#2A2245", fg: "#C9B8FF", stack: "Nuxt 2" },
-  Athenix_Frontend: { dot: "#F472B6", bg: "#3B1C33", fg: "#F9A8D4", stack: "Nuxt 3" },
+  NHCS_Frontend: { dot: "#A78BFA", bg: "#342B55", fg: "#C9B8FF", stack: "Nuxt 2" },
+  Athenix_Frontend: { dot: "#F472B6", bg: "#47223D", fg: "#F9A8D4", stack: "Nuxt 3" },
   "klip-frontend": { dot: "#A3E635", bg: "#26360F", fg: "#C6F27A", stack: "React 19 + Vite" },
   "HCPlus Mobile": { dot: "#7DD3FC", bg: "#14304A", fg: "#A9E2FD", stack: "Flutter" },
 };
-const NEUTRAL = { dot: "#8B95A3", bg: "#1E242C", fg: "#C2CAD4", stack: "" };
+const NEUTRAL = { dot: "#9CA6B3", bg: "#2F3742", fg: "#C2CAD4", stack: "" };
 export const projectColor = (label?: string) => (label && PROJECT_COLORS[label]) || NEUTRAL;
 /** The single registered label of a ticket, or undefined when it has none or several. */
 export const projectOf = (t: Ticket, registered: string[]) => {
```
