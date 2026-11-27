# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 19
SOURCE: 18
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
- user-visible: src/app/page.tsx, src/app/queue/page.tsx, src/app/login/page.tsx, src/components/Avatar.tsx
- tests: tests/sessions.test.ts
- changed source files without a test: server.ts, src/server/auth.ts, src/server/config.ts, src/server/db.ts, src/server/sync.ts, src/server/draft.ts, src/server/runner.ts, src/server/sessions.ts, src/server/hooks.ts, src/server/detectors.ts, src/server/gitea.ts, src/server/writeback.ts, src/server/api.ts, src/app/page.tsx, src/app/queue/page.tsx, src/app/login/page.tsx, src/components/Avatar.tsx, deploy/nginx.example.conf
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
