# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 11
SOURCE: 8
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: declared by the user (measured M: 8 source files, no sensitive path)
- sensitive: none
- user-visible: src/app/sessions/[ref]/page.tsx, src/components/ui.tsx
- tests: tests/sessions.test.ts, tests/milestones.test.ts, e2e/app.spec.ts
- changed source files without a test: src/server/db.ts, src/server/hooks.ts, src/server/sessions.ts, src/server/notifications.ts, server.ts, src/app/sessions/[ref]/page.tsx, src/components/ui.tsx, src/server/fixture.ts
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
