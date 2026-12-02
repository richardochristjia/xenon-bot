# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 11
SOURCE: 7
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: declared by the user (measured M: 7 source files, no sensitive path)
- sensitive: none
- user-visible: src/components/Workflow.tsx, src/app/globals.css, src/app/sessions/[ref]/page.tsx
- tests: tests/workflow.test.ts, tests/workflow-layout.test.ts, tests/core.test.ts, e2e/app.spec.ts
- changed source files without a test: src/server/workflow.ts, src/server/api.ts, src/server/fixture.ts, src/lib/workflow-layout.ts, src/components/Workflow.tsx, src/app/globals.css, src/app/sessions/[ref]/page.tsx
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
