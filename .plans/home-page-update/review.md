# Inline review

Scope: `context-pack.md`, `origin/main...8f0957b`. No repository-specific review skill found.

| Angle | Findings and evidence |
|---|---|
| Correctness | **Act on:** the idle `z` animation crosses atomic/key labels after the compact cell layout (`src/app/home.css` cell metadata/avatar; `src/components/Avatar.tsx` sleep layer). In production fixture S12 at 1440×900, freeze it at 1000 ms: `host` intersects by about 7×3px at 95% opacity. Repeats at 1140, 1024 and 820. |
| Security | No new data exposure or mutation path: Home posts only to existing encoded `/draft`; links use existing session/review rules. `Home requests route…` verifies no POST to `/input`; seen and draft tests verify intended mutations. |
| Structure | One Home-only split boundary; tab panels stay mounted to preserve draft state. Header-height threshold is conservative and independent of split sizing. No new config or dependency. |
| Tests | Interaction/geometry coverage is substantive. Reduced-motion screenshots alone missed the idle overlap; add a deterministic animation-frame assertion with motion enabled. |
| Blast radius | Non-Home smoke and interaction tests on login, Queue, Sessions, Projects and Settings passed in production; no global CSS, shared Shell component or data-service changes. Long-feed wheel test proves only the active desktop panel scrolls. |

App checker also reports page-template rules against a dashboard, rectangular collisions between clipped hexes, contrast against decorative border underlays, and static-export link warnings. See `verification.md` for final triage. Existing continuous animation pause warning is approved out of scope.
