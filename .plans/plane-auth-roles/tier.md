# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 24
SOURCE: 20
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: touches src/server/auth.ts
- sensitive: src/server/auth.ts, src/app/login/page.tsx
- user-visible: src/app/login/page.tsx, src/app/layout.tsx, src/app/icon.svg, src/app/globals.css, src/lib/store.tsx, src/components/Shell.tsx, src/app/page.tsx, src/app/tickets/[ref]/page.tsx, src/app/sessions/[ref]/page.tsx, src/app/settings/page.tsx, src/components/home/HomeFeed.tsx, src/components/home/useHomeShortcuts.ts
- tests: tests/core.test.ts, tests/sync.test.ts, e2e/app.spec.ts
- changed source files without a test: src/server/auth.ts, server.ts, src/server/sessions.ts, src/server/sync.ts, src/server/config.ts, src/server/db.ts, src/server/api.ts, src/server/fixture.ts, src/app/login/page.tsx, src/app/layout.tsx, src/app/icon.svg, src/app/globals.css, src/lib/store.tsx, src/components/Shell.tsx, src/app/page.tsx, src/app/tickets/[ref]/page.tsx, src/app/sessions/[ref]/page.tsx, src/app/settings/page.tsx, src/components/home/HomeFeed.tsx, src/components/home/useHomeShortcuts.ts
- substantial source files (10+ changed lines): none

## Steps
1. Build — sonnet
2. Context pack — sonnet
3. Review (four angles, blast radius) — sonnet
4. Falsify — sonnet
5. Fix, once — opus
6. Simplify and deslop — sonnet
7. Spec check — sonnet
8. Verify — sonnet
9. Push and merge-request link — sonnet
10. Browser walkthrough — sonnet
11. CI status — sonnet

## Skipped
- none
