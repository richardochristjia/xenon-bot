# Context pack

BASE: `origin/main` (`75d4c7d`); reviewed tip `8f0957b`. Eight files, +527/-205 before review fixes.

## Intent
Keep crew attention and current tickets in one fitting desktop viewport. Stack at smaller sizes, retain truthful actions, and relabel/reorder ticket presentation without changing data, routes or backend behavior (`.plans/home-page-update/plan.md`).

## Files
- `src/app/page.tsx:16` — Home-only frame measurement, tab persistence, shortcut coordination and unchanged draft POST.
- `src/app/home.css:24` — scoped split, canvas geometry, responsive roster, footer, tab scroll and ticket rows.
- `src/components/home/AgentStage.tsx:65` — scaled cells, fixed footer, legend/meter and read-only peek.
- `src/components/home/HomeTabs.tsx:8` — manual activation, roving focus, live counts and persistent panel identity.
- `src/components/home/HomeFeed.tsx:16` — filter membership, title-first rows and existing call sites.
- `src/components/home/HomeRequests.tsx:11` — same sorted request cards, revised summary.
- `e2e/app.spec.ts:290` — Home actions, states, scroll, keyboard, viewport and accessibility.
- `.agents/RECORD.md` — three approved Home facts.

## Contracts
- `POST /api/tickets/{encoded ref}/draft`: no body; existing mutation response includes milestone; caller still goes through `post` (`src/app/page.tsx:77`, `src/server/fixture.ts:151`).
- Existing session actions remain links; external review validated and selected in `src/lib/home.ts:26–42`. No session-input calls added.
- Data stays in `homeAttention` and `homeFeed` (`src/lib/home.ts:50,75`). `New` means milestone, while `NEW` means unseen (`src/components/home/HomeFeed.tsx:25,69`).

## Acceptance criteria
1. At 1440×900 Home matches the handoff's 70/30 split within pixel rounding. Document and stage stay put; a long right tab panel scrolls independently. Desktop flower stays fully visible at heights 840–1200, and short/small windows remain usable. Opening peek moves no cell; glows stay centered.
2. Fresh session opens Plane tickets; selected tab survives reload and starts at top when changed. Tabs, filters, panel and requests work keyboard-only, including `n` from Plane tickets. Needs you count stays visible on both tabs and is amber only when positive.
3. All four filters fit a single line at 340px. Each ticket shows a full wrapping title, no excerpt, and name plus avatar when owned. Creation order, unseen state, filtering, action destinations and existing state transitions stay intact. Home never sends session input.
4. **Gate:** all lint, unit, build and production fixture tests pass. Capture the revised screen at 1440, 1280, 1140, 1024, 820, 768, 390 and 320 widths. Run app-filtered `consistency.mjs` against the fixture render; no new app-relevant failures and no clipping, overlap, overflow or accessibility regressions. Document app-only false positives. Existing Home capture/checker report is baseline when available; continuous animation's existing pause finding is out of scope, and reduced motion must remain effective.

## Test entry points
- `npm run lint`; `npm test`; `NEXT_TELEMETRY_DISABLED=1 npm run build`.
- `XENON_E2E_PRODUCTION=1 npm run e2e` (`e2e/app.spec.ts:45,290–623`; committed server-side fixtures S1–S13).
- `.plans/home-page-update/capture.mjs` captures before/after DOM and viewport screenshots from fixture, not real services.

## Diff
Not inline: run `git diff origin/main...HEAD -- src/app/page.tsx src/app/home.css src/components/home/` or `git diff origin/main...HEAD -- e2e/app.spec.ts .agents/RECORD.md`.
