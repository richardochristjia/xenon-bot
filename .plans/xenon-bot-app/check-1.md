# Check 1: Scaffold and core

Read: plan.md (Process, Config, Auth, Fixture, Events), tasks.md, HANDOFF.md §3/§10, repo tree (only README, .gitignore, docs/), installed next@16.2.11 and node v22.22.3 (node:sqlite).

- Plan says Playwright, axe, node-pty, xterm, Agent SDK are in the dependency list; phase 1 needs none of them at runtime. Installed only next/react/react-dom/ws + dev tooling (vitest, tsx, tsc, @playwright/test); node-pty, SDK, xterm, axe, playwright land in the phases that use them.
- Plan says `lint` = `tsc --noEmit`; no eslint. Kept as planned.
- Plan lists `fixture.ts` with HANDOFF sample data and S1-S10; phase 1 ships the scenario toggle + minimal seeded state shape, the full data is filled when UI phase consumes it (HANDOFF §14 not needed by core).
- Plan has no repo scaffold files (README exists, .gitignore already ignores .env, data/, *.db). Reused as is.
- node:sqlite is experimental in Node 22 (prints a warning); acceptable, silenced via NODE_NO_WARNINGS in scripts is not done, left as is.
