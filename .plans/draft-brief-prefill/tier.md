# Tier

TIER: M
LOOP: micro
MODE: estimate
BASE: (file list)
FILES: 9
SOURCE: 6
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: draft-failure-notifications (stacked on open PR #2, which also changes draft.ts)
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: 6 source files, no sensitive path
- sensitive: none
- user-visible: src/app/tickets/[ref]/page.tsx
- tests: tests/draft.test.ts, tests/sessions.test.ts, tests/doctor.test.ts
- changed source files without a test: src/server/draft.ts, src/server/runner.ts, src/server/sessions.ts, src/server/doctor.ts, src/server/fixture.ts, src/app/tickets/[ref]/page.tsx
- substantial source files (10+ changed lines): none

## Steps
1. Build — sonnet
2. Context pack — sonnet
3. Correctness review (one angle) — sonnet
4. Falsify — sonnet
5. Fix, once — opus
6. Verify — sonnet
7. Push and merge-request link — sonnet
8. CI status — sonnet

## Skipped
- four-angle interrogate
- blast radius
- browser walkthrough
- simplify
- spec check
