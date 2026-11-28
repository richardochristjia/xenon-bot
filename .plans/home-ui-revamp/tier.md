# Tier

TIER: L
LOOP: phased
MODE: estimate
BASE: (file list)
FILES: 20
SOURCE: 17
LINES: (not measured)
CONFIG: none
DELIVERY: pr
ORCHESTRATOR: inherit high
BASE_BRANCH: auto
BRANCH_PREFIX: none
FIXTURE: .harness/

## Signals
- why: 17 source files
- sensitive: none
- user-visible: src/app/page.tsx, src/app/globals.css, src/components/Shell.tsx, src/lib/store.tsx, src/features/issues/adapters/plane_issues.rs
- tests: e2e/app.spec.ts, tests/sessions.test.ts, tests/sync.test.ts
- changed source files without a test: src/app/page.tsx, src/app/globals.css, src/components/Shell.tsx, src/lib/store.tsx, src/server/api.ts, src/server/db.ts, src/server/sync.ts, src/server/plane.ts, src/server/hooks.ts, src/server/sessions.ts, src/server/notifications.ts, src/server/fixture.ts, src/server/tickets.ts, server.ts, src/shared/domain/model.rs, src/features/issues/adapters/plane_issues.rs, tests/cli.rs
- substantial source files (10+ changed lines): none

## Steps
1. Build — openai-codex/gpt-6.2-sol (user)
2. Context pack — openai-codex/gpt-6.2-sol (user)
3. Review (four angles, blast radius) — openai-codex/gpt-6.2-sol (user)
4. Falsify — openai-codex/gpt-6.2-sol (user)
5. Fix, once — openai-codex/gpt-6.2-sol (user)
6. Simplify and deslop — openai-codex/gpt-6.2-sol (user)
7. Spec check — openai-codex/gpt-6.2-sol (user)
8. Verify — openai-codex/gpt-6.2-sol (user)
9. Push and merge-request link — openai-codex/gpt-6.2-sol (user)
10. Browser walkthrough — openai-codex/gpt-6.2-sol (user)
11. CI status — openai-codex/gpt-6.2-sol (user)

## Skipped
- none
