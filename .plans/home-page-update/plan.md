# Problem

Home puts a fixed-height crew stage above two ticket lists, so desktop users scroll to reach tickets (`src/app/page.tsx`, `src/app/home.css`). Ticket rows lead with metadata and repeat descriptions (`src/components/home/HomeFeed.tsx`). The supplied handoff brings crew and tickets into one desktop viewport, but its literal dimensions clip in some windows.

## Solution

Make the desktop stage and active ticket tab sit side by side. Keep the crew still when peek opens and keep the active ticket list independently scrollable. At smaller sizes let the page scroll, with the existing touch-friendly roster on phones. Use current state, routes, and actions; change presentation only.

Tier L: roughly six Home source files, a few hundred changed lines, cross-viewport geometry and keyboard behavior; no sensitive path, API, auth, storage schema or route changes. Approved choices: 1A (desktop-only scroll lock), 2A (read-only peek). `handoff.md` captures the designer's exact geometry and copy; this spec takes priority where approved choices, responsive fit, accessibility or proven current behavior conflict. `design.md` carries the approved Design block.

## Dialectical Outcomes (Why)

- Use the supplied layout, not another palette, header, agent design or screen. Desktop scroll lock keeps crew and tickets in view; stacked page scroll at smaller sizes preserves reachability without adding a view switcher.
- Fit to the actual canvas in both dimensions, not viewport height alone. Keep reference sizes when space allows; scale cell contents as space shrinks rather than hard-clipping, deleting metadata outright, or forcing a taller viewport.
- Use the supplied peek footer arrangement but omit inline yes/no buttons. Generic waits and output text do not identify a live binary prompt; the old HTTP input endpoint is intentionally retired. Existing terminal, review and recovery actions remain truthful and `n` still advances requests.
- “For you” and “Agents” are label changes, not new definitions. Preserve the `New` milestone filter separately from unseen badges; don't alter Queue ordering or seen mutations.

## Relevant Files (Where)

| Path (repo-relative) | Role |
|---|---|
| `src/app/page.tsx` | Compose Home split with stage and tab panel; preserve loading/retry, wired store actions and shortcuts; coordinate `n` with tab activation. |
| `src/app/home.css` | Home-only viewport lock, fallback grid/roster, fit-to-canvas stage/footer, tab scroll/focus and ticket rows. |
| `src/components/home/AgentStage.tsx` | Shared coordinates, avatar glow, stage headline, fixed footer swapping legend/meter and read-only peek. |
| `src/components/home/HomeTabs.tsx` (new) | Tablist, tab panels, counts, focus and session selection; pair with page-owned state if needed for `n`. |
| `src/components/home/HomeFeed.tsx` | Title-first rows, filter labels and agent ownership display; preserve current action semantics. |
| `src/components/home/HomeRequests.tsx` | Muted single summary, priority order and unchanged card/anatomy/actions. |
| `e2e/app.spec.ts` | Adapt existing Home tests and add geometry, scroll, keyboard, persistence and state coverage. |
| `.agents/RECORD.md` | Approved durable Home facts, after verification. |

## Key Code Context (What)

```tsx
// src/app/page.tsx — existing state and shortcut inputs
const [selected, setSelected] = useState<number | null>(null);
const requestList = useRef<HTMLUListElement>(null);
const slots = homeSlots(state), { waiting, requests } = homeAttention(state);
const peek = slots.find((s) => s.enabled && s.slot === selected);
const syncing = requested || !!state.syncing;
```

```tsx
// src/components/home/HomeFeed.tsx — current filter semantics
const tickets = homeFeed(state.tickets), projects = state.projects.map((p) => p.planeLabel);
const live = new Map(state.sessions.filter((s) => LIVE.includes(s.status)).map((s) => [s.ticketRef, s]));
const actionable = new Set(requests.map(({ ticket }) => ticket.ref));
const rows = {
  All: tickets, "Needs you": tickets.filter((t) => actionable.has(t.ref)),
  "With agents": tickets.filter((t) => live.has(t.ref)), New: tickets.filter((t) => t.milestone === "new"),
}[filter];
```

```tsx
// src/components/home/AgentStage.tsx — existing coordinates and action contract
const positions = [[-.5, -.75], [.5, -.75], [-1, 0], [1, 0], [.5, .75]] as const;
// ...
<HomeActionLink action={peek.session ? homeSessionAction(peek.session, peek.ticket) : { href: "/queue", label: "Open queue" }} />
```

```ts
// src/lib/home.ts — session action already selects review, recovery or terminal
export function homeSessionAction(session: Session, ticket?: Ticket): HomeAction {
  const review = ticket && currentReview(ticket, session);
  if (review) return { label: "Open review", href: review.url, external: true };
  const action = terminal(session.ticketRef);
  return ["failed", "interrupted"].includes(session.status) ? { ...action, label: "Open recovery" } : action;
}
```

## Implementation Algorithm (How)

### Frame and stage

1. Keep `PageHeader`, rail, state banners, overlays and shared shell behavior. Apply layout rules to `.home-shell` only; don't set global body overflow or modify other routes. At `≥1140px` wide and `≥800px` tall, use the viewport lock when controls and canvas fit. Use flex for shell height allocation (`min-height: 0` where needed) with an interior grid of `minmax(640px, 7fr) minmax(340px, 3fr)` and 32px gap. Desktop content padding 24px block and 32px inline; rail 64px. Use a constrained pane with vertical overflow and `overscroll-behavior: contain` only for active tab body. Banners or wrapped heading that leave insufficient readable canvas space trigger the same page-scroll fallback; if CSS can't detect this, measure available canvas space without resize/fallback oscillation. Do not clip banners, popovers or focus outlines.
2. At 769–1139px, or too short for the split, stack stage and ticket tabs, let the page scroll, and use a width-fitted flower. At ≤768px keep roster rows, scroll naturally, allow footer to grow, and keep 44px touch targets and no horizontal overflow through 320px.
3. Compute anchored desktop flower from one scale. Prefer the handoff height target `(viewport height − 330px) / 2.62` capped at 300px; further bound height by real canvas height and width with breathing/focus space. The flower occupies `2.62 × cell height` × `3.16 × cell width`; width is `0.866 × height`. Do not impose the handoff's 196px floor when it causes crop. Preserve cell slot positions, move nodes and sparks on the same coordinate basis, and keep sparks outside cells. Scale avatar, padding, metadata and content proportionally in short windows, retain readable type, and let the page scroll rather than shrink past usable. Anchor glow to the avatar box, not a percentage down the cell. Keep visible focus and existing reduced motion.
4. Put legend/meter or peek in one 64px desktop space including divider/padding. Selection must not affect stage/cell geometry. Peek displays agent, ticket ref when present, at most two lines of latest output/status in desktop layout, and current action. Wrap unbroken output; use the terminal for full content. Keep mobile wrap and existing hotkeys. Hint reads `⌘1–5 agent · click to peek` with represented capacity as appropriate; remove `n` from hint, not behavior.

### Tabbed ticket panel

1. Type the tab IDs as `plane | needs`; default `plane`. Read a namespaced `sessionStorage` value on the client, accepting only known IDs, and save only on activation so hydration doesn't overwrite a stored tab. Temporarily unavailable storage falls back to in-memory behavior. Fresh independent browser session defaults to Plane; reload in same tab restores selected tab. Keep per-tab UI state (filter, pending draft) through switches and do not reset active tab or focus when live data updates.
2. Put Plane tickets first. Plane count uses all open feed tickets; Needs you count uses `homeAttention(state).requests`, not waiting agents or notifications. Color the latter badge amber iff positive; expose its contextual waiting count to assistive tech on both tabs. Use real buttons with `role=tab`, stable IDs, `aria-controls`, `aria-selected`, roving `tabIndex`; arrows wrap and Home/End jump (focus only); Enter/Space/click activates. Label panels with tabs, make active panel focusable, hide inactive content from focus and accessibility tree, and reset panel scroll on activation. Keep visually hidden panel titles.
3. Needs you summary shows item count, priority sort and oldest wait when known. Existing `homeAttention` computes priority/age and actions; keep those. If `n` is pressed with requests from Plane, activate Needs you then focus the first request action after it is visible; in Needs you advance to the next action and wrap. `n` with zero requests is a no-op; respect existing keyboard/editable/terminal/dialog guards. Keep independent Bell/rail/session counts intact.

### Ticket rows

1. Keep `homeFeed(state.tickets)` as creation-time source; no resort on tab/filter switches. Keep IDs/labels separate if useful for stable filters. All = queue project open tickets; For you = current `requests` membership; Agents = current live session membership; New = `milestone === "new"`, not `seen === false`. Counts follow those same sets. Equal-share single-row buttons, `aria-pressed`, compact gaps, hide decorative icon in narrow layouts before clipping content. Preserve four labels and counts at 340px.
2. Order each row title link + creation age, wrapping project/color/ref/priority/NEW, then status/agent/action. Full title wraps including unbroken words, no excerpt rendered, including empty description copy. Keep fallback for unavailable creation date and notice. Show agent name with existing Avatar for live session; preserve Xenon for drafting/needs-info/prompt-ready stages that already show its avatar. No decorative avatar or guessed owner for unowned rows. Mark redundant accessible avatar name as decorative when text gives agent name.
3. Keep title always linking to ticket details; Draft prompt for new ticket using existing post with disabled/pending state; Open when actionable and View otherwise with same existing detail/session destinations. Use current failure/milestone tones, unseen stripe and tag. No change to seen update timing, action handlers, recovery, Queue, or descriptions on ticket detail.

## Phases

1. **Frame and stage:** establish Home-only viewport shell and responsive fallback; rework scalable flower, avatar glow and footer swap.
2. **Tabbed ticket panel:** wire counts, keyboard/persistence/single scroll; retain the Needs you summary and actions and wire `n` across tabs.
3. **Ticket rows:** change filters and row presentation, preserve all state/action semantics.
4. **Verify and record:** adapt fixture tests, add new checks, generate after evidence and compare with baseline; run final Verification and write exact Record entries last if still true.

## Anti-Goals (Out of Scope)

- Inline reply buttons, PTY/input work, prompt detection, new shortcut meanings.
- Backend, Plane CLI, store/API contracts, routes, auth/login, Queue sort, Notifications semantics, dependency changes, avatar redesign, landing-page visuals or migration.
- Restoring or committing pre-existing local work. Start from committed base; keep saved WIP separate. Planning artwork and captures are evidence, not product assets; don't stage unrelated `.lavish/` or earlier task artifacts.

## Edge Cases & Gotchas

- Raw reference cross-axis clipping: at 1024×900 panel clipped by 84px; at 1280×1200 flower 821px wide in a 746px canvas; at 1440×800 a banner left 428px of canvas for a 514px flower. Literal flex/border-box yielded 911/369px, not 896/384px. Constrained grid and canvas-relative probe produced exact 896/384px at 1440×900, kept seven boxes in bounds in five desktop cases and fit three-digit filter counts at 340px. It did not prove production cell-label fit or scrolling.
- Use actual layout measurements including banner growth and width, not only media thresholds. Avoid viewport min-height that hides content at 720px, scroll trapping on tablets, footer wrap moving cells, and SVG sparks or focus edges crossing clipped cells.
- Tabs are not a filter. Switching must not restart a draft, steal focus on live update, or leave an inactive panel focusable. Selected tab remains even if count hits zero. On an explicit tab switch, reset scroll; do not reset on data refresh.
- Needs you list age can be unavailable; preserve zero and unknown states. Existing waiting actor, review-generation and recovery logic is authoritative. Preserve creation date vs last update, and `New` lifecycle vs unseen distinction. Long titles, content and agent output must not create a horizontal scrollbar.
- Baseline production capture/report referenced during planning was local evidence from previous Home work. Capture representative committed-base baseline before editing if practical, under this task; don't need or stage previous local artifacts. Existing continuous avatar/spark pause warning is explicitly out of scope, but reduced motion must still work.

## Navigation Anchors

- `Agents`, `useHomeShortcuts`, `Frame`, `PageHeader`, `StateBanner` for page composition and global controls.
- `AgentStage`, `SlotCell`, `CellAvatar`, `Decorations`, `homeSlots`, `homeSessionAction` for crew rendering.
- `HomeFeed`, `HomeRequests`, `homeFeed`, `homeAttention`, `HomeActionLink` for sorting, waiting, count and action behavior.
- Existing Home scenarios in `e2e/app.spec.ts` and `tests/home.test.ts`; isolated fixture built into `src/server/fixture.ts` through `playwright.config.ts`.

## Dependency Mappings

- No packages or external services. Tabs use existing React and native DOM/browser storage. Existing Home components, CSS tokens, Avatar/AGENTS and icon vocabulary, `homeFeed`/`homeAttention`/`homeSlots`, store and HomeActionLink stay in use.
- Playwright includes the existing fake `XENON_FIXTURE=1` through `playwright.config.ts`. This is distinct from the configured generic `.harness/` walkthrough, which is absent; skip only that generic step and report it. The approved production fixture suite and design gate still run. Never use the real backend.

## Acceptance Criteria

1. At 1440×900 Home matches the handoff's 70/30 split within pixel rounding. Document and stage stay put; a long right tab panel scrolls independently. Desktop flower stays fully visible at heights 840–1200, and short/small windows remain usable. Opening peek moves no cell; glows stay centered.
2. Fresh session opens Plane tickets; selected tab survives reload and starts at top when changed. Tabs, filters, panel and requests work keyboard-only, including `n` from Plane tickets. Needs you count stays visible on both tabs and is amber only when positive.
3. All four filters fit a single line at 340px. Each ticket shows a full wrapping title, no excerpt, and name plus avatar when owned. Creation order, unseen state, filtering, action destinations and existing state transitions stay intact. Home never sends session input.
4. **Gate:** all lint, unit, build and production fixture tests pass. Capture the revised screen at 1440, 1280, 1140, 1024, 820, 768, 390 and 320 widths. Run app-filtered `consistency.mjs` against the fixture render; no new app-relevant failures and no clipping, overlap, overflow or accessibility regressions. Document app-only false positives. Existing Home capture/checker report is baseline when available; continuous animation's existing pause finding is out of scope, and reduced motion must remain effective.

Manual checks: none; isolated fixture covers approved scope.

## Test Strategies

| Case | How and expected result |
|---|---|
| Desktop split | Playwright long fixture list at 1440×900: assert 70/30 geometry within rounding, document unchanged, panel scrolled and header/tab/stage coordinates unchanged. Include same-height no/long list states. |
| Flower and peek | 1440×800/840/900/1200, 1280×1200, 1140 boundary and banner; assert inside actual bounds and text polygons, no cell movement on select/clear, two-line peek in desktop mode, focus/glow centers; verify no clip or fallback trap. |
| Tabs and keyboard | Verify fresh/restored tab; keyboard roving, Enter/Space, Tab order and ARIA; measure scroll reset; test `n` from inactive/active/empty panel, no `y` input; update fixture counts across tabs. |
| Feed and requests | Assert filter mapping, counts, title/full wrap and absent excerpts, avatar/name for owned rows, unseen separate from `New`, create times and missing-date notice, Draft prompt and real hrefs, read-only peek, existing detail/terminal/review/recovery behavior. |
| Responsive and shared shell | 1024, 820, 768, 390, 320: reachable tabs, filters, footer, menus and 44px phone targets; no overflow and existing coloring, light/system and reduced motion; full non-Home regression suite. |

Commands: `npm run lint`, `npm test`, `NEXT_TELEMETRY_DISABLED=1 npm run build`, `XENON_E2E_PRODUCTION=1 npm run e2e`. Use fixture screenshots/serialized DOM with app-filtered consistency checker and disposable Chromium profile as described in `design.md`. Measure content fit and keyboard behavior from the production fixture, not static handoff screenshots.

## Record Updates

- (home) On desktop viewports that fit the side-by-side layout, Agents Home locks page scroll and only the active ticket tab body scrolls.
- (home) The Agents Home ticket panel defaults to Plane tickets and remembers its active tab for the browser session.
- (home) The Agents Home peek previews agent output without sending input to the session.
