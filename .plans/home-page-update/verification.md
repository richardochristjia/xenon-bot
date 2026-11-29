# Home design and regression verification

## Fixture

- Before: committed base `75d4c7d`; after: Home redesign with idle-motion fix at `3e77746`. Data: shipped S12 production fixture; no live backend.
- Local captures: `taste/{before,after}/{1440x900,1280x1200,1140x900,1024x900,820x900,768x900,390x844,320x720,1440x800,1440x840,1440x1200,1440x720}.png`. `taste/after/needs-you.png` and `taste/after/peek.png` show alternate states. Rendered DOM and inlined CSS: `taste/{before,after}/fixture.html`. Raw checker JSON and crops: `taste/{before,after}/checker/`. Generated files are local, not product assets or committed binaries.
- Lint and `git diff --check` passed. `npm test`: 89 passed. `NEXT_TELEMETRY_DISABLED=1 npm run build`: passed. `XENON_E2E_PRODUCTION=1 npm run e2e`: 28 passed, including axe, both tabs, isolated panel scroll, narrow/short layout, state retention, pending draft, actions and live counts.
- Tests ran from ignored repo-local `.taste-skill/test-app` to avoid touching the existing Next process. Only the Playwright fixture config overrides to port 14600. Unit tests used a temporary CommonJS directory and PATH without installed `plane` or `claude`; otherwise the unrelated doctor suite can invoke host tools and time out. No dependency or app configuration changed.
- To try in a free checkout: `npm run lint`; `npm test`; `NEXT_TELEMETRY_DISABLED=1 npm run build`; `XENON_E2E_PRODUCTION=1 npm run e2e`. To capture with an already running isolated **production fixture**: `node .plans/home-page-update/capture.mjs .plans/home-page-update/taste/after http://localhost:4600`.

## App gate

```sh
node <taste>/scripts/consistency.mjs .plans/home-page-update/taste/after/fixture.html \
  --widths 1440,1280,1140,1024,820,768,390,320 --profile .taste-skill/chromium-verify \
  --no-rhythm --no-tiles --no-visuals --no-address --json \
  --out .plans/home-page-update/taste/after/checker
```

Design-forge app filter removes `cta`, `copy-headline`, `effects-fit`, `copy-fact`, `copy-actions` from `checks`. All eight requested widths ran without errors. Checker reported failures; none of the final findings are app regressions after the triage below.

| Measure | Committed base | Final |
|---|---:|---:|
| Raw findings (FAIL / WARN) | 134 / 77 | 112 / 77 |
| App-filtered check IDs (FAIL / WARN) | 11 / 13 | 11 / 14 |
| App-filtered width findings (FAIL / WARN) | 126 / 73 | 104 / 72 |
| New app-relevant failures | — | 0 |

`overlap-text` no longer fails. `flush` is the only new FAIL check ID relative to baseline; `button-styles` moved from FAIL to WARN.

| Finding | Disposition and proof |
|---|---|
| `overlap-text` | Intermediate report showed idle glyph crossing metadata. Production animation sampled at 500–2000ms reproduced it; fixed and the same test now passes. |
| `spill` | Rectangular bounds of adjacent pointy hex cells cross, not their clipped shapes. Screenshot and fixture probe verify all seven boxes inside their canvas and text/avatar/track bounds inside each declared hex polygon. |
| `text-contrast` | Checker reads the edge color under the opaque `::before` cell interiors. Chromium measurement against the composited rendered interior yields minimum 5.85:1 dark / 5.45:1 light for sampled enabled-cell metadata, status, refs and symbols. Axe passes in both themes. |
| `hero-fill`, `no-visual`, `text-only` | Page template wants full-screen hero and illustrations. Dashboard has no hero or closing promo by design. |
| `flush`, `nav`, `off-grid` | Checker treats tab and stage as vertically sequential bands, compares separate shell and pane gutters, or measures rail labels as a column; actual tab-to-panel gap 12px, desktop stage-to-tabs gap 32px, no shell/row overrun. |
| `heading-scale` | Shared 16px page label and stronger 24px stage headline preserve approved hierarchy. Footer legend captions and ticket titles intentionally use different visual sizes. |
| `hover-move` | Dashboard row is not a single linked card: its title is already a hover-underlined link; card movement would disrupt scroll. |
| `loop-pause` | Existing continuous idle/avatar/spark motion explicitly allowed by the plan. Playwright verifies reduced motion. |
| `links`, `placeholder` (WARN) | Static DOM export cannot render app routes; fake review URL is intentional fixture data. Production Playwright tests real navigable app destinations and the fixture review href. |

## App rubric (out of 14)

Scored from paired captures, 0–2 per mode rule. Before: 11 (question 1, system 1, states 2, phone 2, contrast/touch 2, squint 1, grayscale 2). After: 14 (2 each). Side-by-side attention and ticket hierarchy is visible on entry, phone targets retained, and state still uses words and symbols as well as color.
