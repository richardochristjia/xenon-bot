# Tier

TIER: M
LOOP: micro
MODE: estimate
BASE: (file list)
FILES: 5
SOURCE: 3
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: 3 source files, no sensitive path
- sensitive: none
- user-visible: src/components/Terminal.tsx, src/app/globals.css
- tests: tests/sessions.test.ts, e2e/app.spec.ts
- changed source files without a test: src/server/hooks.ts, src/components/Terminal.tsx, src/app/globals.css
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
