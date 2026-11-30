# Tier

TIER: S
LOOP: micro
MODE: estimate
BASE: (file list)
FILES: 2
SOURCE: 1
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: one source file, no sensitive path, and it has a test
- sensitive: none
- user-visible: src/app/home.css
- tests: e2e/app.spec.ts
- changed source files without a test: src/app/home.css
- substantial source files (10+ changed lines): none

## Steps
1. Build (implement, unit test, lint, commit) — sonnet
2. Push and merge-request link — sonnet
3. CI status — sonnet

## Skipped
- plan
- context pack
- review
- browser walkthrough
