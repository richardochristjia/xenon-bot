# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 13
SOURCE: 10
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: touches src/server/auth.ts
- sensitive: src/server/auth.ts
- user-visible: src/components/AskWidget.tsx, src/components/Shell.tsx, src/app/globals.css
- tests: tests/ask.test.ts, tests/core.test.ts, e2e/app.spec.ts
- changed source files without a test: src/server/ask.ts, src/server/auth.ts, src/server/worktree.ts, src/server/draft.ts, src/server/fixture.ts, server.ts, src/lib/ask-place.ts, src/components/AskWidget.tsx, src/components/Shell.tsx, src/app/globals.css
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
