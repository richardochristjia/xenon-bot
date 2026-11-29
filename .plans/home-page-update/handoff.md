# xenon-bot · Home page (Agents) · Layout update handoff

Reference text from the original design bundle. Its `screens/` and `design-reference/` paths refer to that bundle, not the repository. Follow `plan.md` where the approved small-window and read-only peek decisions differ.

This doc covers the changes made to the home page after `HOME-PAGE.md` was written. Where the two conflict, **this doc wins**. Everything not mentioned here (tokens, rail, header, avatar component, hex cell contents, Needs you card anatomy, motion, icon map) is unchanged from `HOME-PAGE.md` and `HANDOFF.md`.

Design reference: `design-reference/Monitor.dc.html` (artboard "01 · Agents" on the canvas). Screens below are rendered at 1440×900 (2x).

| Screen | File |
|---|---|
| Default view: Plane tickets tab | `screens/01-home-plane-tab.png` |
| Needs you tab selected | `screens/02-home-needs-tab.png` |
| Agent selected, peek open (Neon's question) | `screens/03-home-peek-open.png` |
| Known limit: 1440×800 viewport | `screens/04-known-limit-800px.png` |

![Default view](screens/01-home-plane-tab.png)

---

## 1. What changed (summary)

| Area | Before (`HOME-PAGE.md`) | Now |
|---|---|---|
| Page shell | Page scrolls; stage is `position: sticky` | App shell locked to the viewport (`100vh`). Only the right panel scrolls. |
| Split | 50 / 50 | Agents panel **70%**, right panel **30%** |
| Agents panel height | Fixed 640px stage | Fills the full available height |
| Honeycomb size | Fixed cells, 204×236 px | Cells sized from viewport height (CSS variables), never cropped |
| Peek bar | Inside the stage, pushed content | Swaps into a fixed 64px footer, so the honeycomb never resizes |
| Right panel | Needs you and Plane tickets stacked | **Tabs**: Plane tickets (default, first) and Needs you |
| Plane filters | Wrapping pills: All, Needs you, With agents, New | One row, equal share: **All, For you, Agents, New** |
| Plane ticket row | Ref line, title, description, footer | **Title first**, meta line, footer with agent name. **No description.** |

Sections 3.1 to 3.4, 5.2, 5.4, 6 (header only) and 7 of `HOME-PAGE.md` are superseded by this doc.

---

## 2. Page shell

```
┌ rail ───┬────────────────────── main ───────────────────────────────┐
│         │ header (unchanged)                                        │
│         ├───────────────────────────────────────────────────────────┤
│         │ ┌──── Agents panel (flex 7) ────┐ 32 ┌ right (flex 3) ┐   │
│         │ │ headline row                  │    │ tab bar        │   │
│         │ │                               │    ├────────────────┤   │
│         │ │ honeycomb (fills)             │    │ tab panel      │   │
│         │ │                               │    │ (scrolls)      │   │
│         │ ├───────────────────────────────┤    │                │   │
│         │ │ footer 64 (legend or peek)    │    │                │   │
│         │ └───────────────────────────────┘    └────────────────┘   │
└─────────┴───────────────────────────────────────────────────────────┘
```

| Element | Spec |
|---|---|
| App root | `height: 100vh; min-height: 720px; display: flex; overflow: hidden;` bg `#0E1116` |
| Main | `flex: 1; min-height: 0; padding: 24px 32px; display: flex; flex-direction: column; overflow: hidden` |
| Split row | `flex: 1; min-height: 0; display: flex; gap: 32px; align-items: stretch` |
| Agents panel | `flex: 7 1 0; min-width: 640px; min-height: 0;` radius 24, bg `#0F1318`, border `1px #1B2028`, padding `22px 24px 18px`, column, gap 14, `overflow: hidden` |
| Right panel | `flex: 3 1 0; min-width: 340px; min-height: 0;` column, gap 16 |

The document itself must never scroll. Only the right tab panel scrolls (`overflow-y: auto; overscroll-behavior: contain`), with a thin scrollbar (`#2C343F` thumb, transparent track). The panel uses `padding-right: 8px; margin-right: -8px` so the scrollbar sits outside the cards, and `overflow-x: hidden`.

---

## 3. Agents panel

### 3.1 Headline row
Unchanged content. H1 is 24px / 600 / `-0.02em`. The keyboard hint on the right is shortened to `⌘1–5 agent · click to peek` and is `white-space: nowrap`, so the row never wraps.

### 3.2 Honeycomb box (fit-to-height)

The box takes all remaining height (`flex: 1; min-height: 0; overflow: hidden; border-radius: 16px; margin: 0 -8px`) and defines two CSS variables that drive every cell, node and spark position:

```css
--hh: clamp(196px, calc((100vh - 330px) / 2.62), 300px);  /* cell height */
--hw: calc(var(--hh) * 0.866);                             /* cell width (pointy-top hex) */
```

Why these numbers:
- `330px` is the vertical space used by the header, main padding, panel padding, headline row and footer.
- The flower is three rows tall with row pitch `0.75 × 1.08`, so its total height is `(1 + 1.5 × 1.08) × hh = 2.62 × hh`. Dividing the free height by 2.62 makes the flower fit exactly.
- At 1440×900 this gives cells of about **188 × 218 px** with about 25px of clear space above and below the flower.

**Cell placement.** Every cell is absolutely positioned from the box centre. `HG = 1.08` is the spacing factor (gap between cells).

```
left = calc(50% + (dx * 1.08 - 0.5) * var(--hw))
top  = calc(50% + (dy * 1.08 - 0.5) * var(--hh))
width = var(--hw); height = var(--hh)
```

| Cell | dx | dy |
|---|---|---|
| Xenon (host, centre) | 0 | 0 |
| Helium (slot 1) | -0.5 | -0.75 |
| Neon (slot 2) | 0.5 | -0.75 |
| Argon (slot 3) | -1 | 0 |
| Krypton (slot 4) | 1 | 0 |
| Og (empty seat) | -0.5 | 0.75 |
| Radon (slot 5) | 0.5 | 0.75 |

**Junction nodes** (10px dots where cells meet) use the same variables: `left = 50% + vx * 1.08 * 1.02 * hw - 5px`, `top = 50% + vy * 0.5 * 1.08 * 1.04 * hh - 5px`.

**Sparks** (background twinkles) sit just outside the left and right edges of the flower: `x = ±(1.66 to 1.90) × hw`, `y = (-1.0 to 0.95) × hh` from centre. They must never overlap a cell.

**Cell contents** (unchanged order: meta row, avatar, name, status, ref, progress track) with these sizes:

| Part | Spec |
|---|---|
| Inner padding | `0 16px`, gap 5, centred |
| Meta row (minutes, ⌘ key) | width 96px, JetBrains Mono 10.5px |
| Avatar | 66px, flat 2D component, status-driven animation |
| Avatar glow | 92px circle **centred on the avatar** (not the cell), agent RGB at 0.16 alpha (0.07 when napping). Xenon: 94px, `rgba(96,165,250,0.14)` |
| Name | 15px / 700, element symbol chip before it |
| Status | 12.5px, max-width 156px, line-height 1.3 (amber 600 when waiting, mono 11.5px blue when working) |

### 3.3 Footer (fixed 64px)

`flex: none; height: 64px; padding-top: 14px; border-top: 1px solid #1B2028`. It shows **one of two things**, never both:

- **Nothing selected:** the outline legend on the left, the session meter on the right (unchanged visuals).
- **Agent selected:** the peek bar (who, latest line, y/n buttons for questions, "Open terminal →"). The peek line is clamped to **2 lines** (`-webkit-line-clamp: 2`); the full text lives in the session terminal.

Because the footer height is fixed, selecting an agent never resizes or moves the honeycomb. See `screens/03-home-peek-open.png`.

---

## 4. Right panel: tabs

### 4.1 Tab bar

![Needs you tab](screens/02-home-needs-tab.png)

| Part | Spec |
|---|---|
| Container | `role="tablist"`, flex, gap 4, padding 4, radius 12, bg `#11151B`, border `1px #1B2028` |
| Tab order | **1. Plane tickets** (icon: checklist), **2. Needs you** (icon: diamond) |
| Default tab | **Plane tickets** |
| Tab button | `role="tab"`, `aria-selected`, `flex: 1 1 0`, height 38, radius 9, 13px / 600, icon 14px + label + count, gap 8, nowrap |
| Selected | bg `#1B2230`, border `1px #2C343F`, text `#E6EAF0` |
| Unselected | transparent bg and border, text `#8B95A3` |
| Count badge | 20px tall pill, min-width 20, 11px / 700. Plane: bg `#262D37`, text `#C2CAD4`. Needs you: **amber** bg `#F5A524`, text `#1A1204` while count > 0, else neutral like Plane |

The amber Needs you badge is the only amber in the right panel when the Plane tab is open. It is the signal that approvals are waiting, so it must stay visible on the Plane tab.

### 4.2 Tab panel

`role="tabpanel"`, labelled by the selected tab name, `tabindex="0"`, column, gap 16, the only scroll container on the page. Each tab keeps a visually hidden `<h2>` ("Plane tickets" / "Needs you") for screen readers; the visible title lives in the tab.

**Remember the selected tab** for the session (in-memory or local storage). Switching tabs resets the panel scroll to top.

### 4.3 Needs you tab
Cards are unchanged from `HOME-PAGE.md` §6. Only the header changes: a single muted line, `{n} items · sorted by priority · oldest waiting {age}` (12.5px, `#8B95A3`). No border under it.

---

## 5. Plane tickets tab

![Plane tickets tab](screens/01-home-plane-tab.png)

### 5.1 Header line
Left: `{n} open · newest first` (12.5px, `#8B95A3`). Right: `Open queue →` link to the Queue page. No icon, no border.

### 5.2 Filter chips (one row, never scrolls)

| Part | Spec |
|---|---|
| Group | `role="group"`, `aria-label="Filter Plane tickets"`, flex, **nowrap**, gap 6, `min-width: 0` |
| Chips | **All**, **For you**, **Agents**, **New**, each followed by its count, e.g. `For you 5` |
| Chip | `<button aria-pressed>`, `flex: 1 1 auto; min-width: 0`, height 30, padding `0 9px`, radius 15, 12px, icon 13px + gap 5, centred, nowrap |
| Off | border `1px #262D37`, transparent bg, text `#AEB7C2` |
| On | border `1px #3A4350`, bg `#1F2630`, text `#E6EAF0` |
| Icons | All: list · For you: diamond · Agents: crew · New: plus |

"For you" was renamed from "Needs you" so it does not clash with the tab name. It filters tickets in a waiting state (Needs info, Prompt ready, Plan ready, Question).

### 5.3 Ticket row

Rows sit in one card (radius 16, bg `#11151B`, border `1px #1E242C`, `overflow: hidden`). Rows are separated by `1px #1B2028`. A row is a column, gap 10, padding `18px 20px 16px`. New tickets get a 3px blue inset bar on the left (`box-shadow: inset 3px 0 0 #5B9DFF`).

```
┌─────────────────────────────────────────────────┐
│ Attendance summary export            ⏱ 20m ago  │  1. title + age
│ ● NHCS_ESS_MSS  FRONTENDWO-21  ▮▮▯ Medium  NEW  │  2. meta (wraps)
│ (+) New                         [✎ Draft prompt] │  3. footer
└─────────────────────────────────────────────────┘
│ Fix approval email + leave balance       ⏱ 2h ago│
│ widget                                           │
│ ● NHCS_Frontend  FRONTENDWO-20  ▯▯▯ None         │
│ (!) Needs info   🤖 Xenon                 Open → │
```

| Line | Contents and spec |
|---|---|
| 1. Title | `<h3>` 14.5px / 600, line-height 1.4, `#E6EAF0`, **wraps, never truncates**. Right: clock icon 12px + age, 11.5px `#8B95A3`, nowrap, `margin-top: 2px` to align with the first text line |
| 2. Meta | Wrapping row, gap `6px 10px`: project colour dot (8px) + project name 12px `#AEB7C2` · ref in JetBrains Mono 11.5px `#8B95A3` · priority bars + label 11.5px in priority colour · `NEW` badge (10px / 700, `0.06em`, bg `#152742`, text `#9CC2FF`, radius 4) when new |
| 3. Footer | Row, gap 10, `padding-top: 4px`: status pill (height 24, radius 11, 11.5px / 500, icon 13px, tone colours) · agent avatar 22px **+ agent name** 12px `#AEB7C2` (only when an agent owns it) · spacer · action on the right |
| Action | New ticket: `Draft prompt` button (height 30, radius 7, bg `#1B2230`, border `#2C343F`, 12px / 500, pen icon). Otherwise a link: `Open →` when waiting on you, `View →` when an agent is working or done (12.5px / 500, height 30) |

**The ticket description is not shown on the home page.** It stays on the ticket detail page. Do not render an excerpt, even truncated.

Status pill tones (unchanged): idle `#1E242C` / `#C2CAD4`, waiting `#2A2110` / `#F7C46A`, running `#152742` / `#9CC2FF`, done `#1C3B2C` / `#9BE3BF`.

---

## 6. Data bindings added

| Binding | Source |
|---|---|
| `activeTab` | `'plane' | 'needs'`, default `'plane'`, persisted per session |
| `planeCount` | open tickets in the "Frontend Work" Plane project |
| `needsCount` | gate items + questions + needs-info tickets waiting on the user |
| Ticket `agent` + `agentName` | the crew member currently attached to the ticket's session, if any |
| `--hh` / `--hw` | pure CSS, no JS needed. If your stack computes layout in JS, use the same formula with `window.innerHeight` |

---

## 7. Accessibility

- Tabs follow the WAI-ARIA tabs pattern: Left and Right arrows move between tabs, Home and End jump to first and last, Enter or Space selects (or select on focus, your choice, be consistent).
- The tab panel is focusable (`tabindex="0"`) so keyboard users can scroll it.
- The Needs you count badge needs an accessible name, e.g. `aria-label="5 waiting"`.
- Filter chips are toggle buttons with `aria-pressed`.
- Contrast: every text colour above passes 4.5:1 on its background.

---

## 8. Known limit

Below roughly **840px** of viewport height, `--hh` hits its 196px floor. The flower still fits and is not cropped, but cell contents get tight: the meta numbers touch the hex edges and long status lines wrap (see `screens/04-known-limit-800px.png`). Options for your agent, pick one:

1. Scale cell contents with the cell (container query units on the cell: avatar `~30cqh`, text sizes in `cqh`).
2. Below 840px, hide the meta row and progress track inside cells.
3. Raise the root `min-height` to 860px so short windows scroll the page instead of squeezing the flower.

Option 1 is the closest to the design intent.

---

## 9. Acceptance checklist

- [ ] At 1440×900 the page has no document scroll; only the right tab panel scrolls.
- [ ] Agents panel is 70% and the right panel 30% of the split row (minimums 640px and 340px).
- [ ] All seven hex cells are fully visible with clear space above and below, at heights from 840px to 1200px.
- [ ] Resizing the window height resizes the flower smoothly, with no jump or crop.
- [ ] Avatar glows stay centred on the avatars at every size.
- [ ] Selecting an agent swaps the footer to the peek bar without moving the honeycomb by a single pixel.
- [ ] The tab bar shows Plane tickets first and selected on first load.
- [ ] The Needs you badge is amber whenever its count is above 0, on either tab.
- [ ] The four filter chips fit on one row at 340px panel width; no horizontal scroll anywhere.
- [ ] Ticket rows show title first, never truncated, and no description.
- [ ] Rows owned by an agent show its avatar and name in the footer.
- [ ] Tabs and chips work with keyboard only.
