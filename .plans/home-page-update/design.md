## Design

- Plan folder: .plans/home-page-update/
- Mode: app-screen redesign.
- Look: existing Home tokens and components, with the supplied handoff as fixed direction. Keep dark, light, system and reduced-motion behavior. No new assets or dependencies.
- Hierarchy: crew attention and current ticket first; tab counts and row status second; refs, age and capacity third. Use the handoff’s 24px stage heading, 14.5px ticket title and compact meta text. Give the outer split more space than card/list internals. Keep existing avatars, status pills, priority markers and action styles.
- States: retain skeleton/retry before usable state; keep existing no-ticket and no-request copy, sync/stale and blocked banners, and disabled actions. Keep waiting, working, free, disabled and recovery visually distinct. Signed-out users still see login.

### Responsive matrix

| Viewport | Stage and peek | Ticket panel |
|---|---|---|
| ≥1140px wide, ≥800px tall, enough room after banners | Viewport-locked split; size flower to the actual canvas; fixed 64px footer. | Tabs stay fixed. Only the active tab body scrolls. |
| 769–1139px wide, or too short to fit both | Stack stage above ticket tabs. Keep a width-fitted flower; let footer grow if controls need room. | Use page scroll, not a nested scroll trap. |
| ≤768px wide, including 390 and 320 | Existing roster rows, peek below them, 44px touch targets. | Same tabs below roster; one-row compact filters, wrapping rows, no sideways scroll. |

### Browser probes

Throwaway Chromium probe: literal flex/minimum sizes fit at 1440×900 but missed the exact split (911/369px), clipped the right panel by 84px at 1024×900, and produced an 821px flower in a 746px canvas at 1280×1200. At 1440×800 an 88px banner reduced canvas height to 428px while the flower remained 514px tall.

Constrained grid and canvas-relative sizing probe hit 896/384px at 1440×900, kept all seven cell boxes inside the canvas in all five desktop cases, and fit four compact chips with three-digit counts at 340px. This proves the sizing approach, not production cell-text fit; check that in the fixture.

### Gate

- Direction: supplied “01 · Agents” artboard; see `handoff.md` for dimensions, anatomy, colors and copy. No new deal or tokens to print.
- Representation: crew status in hex cells (roster on phone), attention and ticket totals in tab badges, ticket state and ownership in row footers, selection in the read-only peek.
- Capture production fixture at widths 1440, 1280, 1140, 1024, 820, 768, 390, 320. See `plan.md` for height coverage. Keep captures in `.plans/home-page-update/taste/after/`.
- Run design-taste-frontend `scripts/consistency.mjs` against the captured fixture DOM and CSS at named widths, with `--profile` pointing to disposable Chromium profile, flags `--no-rhythm --no-tiles --no-visuals --no-address --json` and `--out .plans/home-page-update/taste/after/checker`. Use the app filter in design-forge `modes/app.md`; document app-only false positives and measure actual clipping, overlap, overflow, contrast and accessibility. No new app-relevant failures. Prior continuous animation pause finding is out of scope; honor reduced motion and don't treat a quick check as evidence for motion. Include before/after counts and app rubric from fixture evidence when available.
