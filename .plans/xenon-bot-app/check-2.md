# Check 2: Plane sync and queue model

Read: plan.md (Sync, Plane CLI JSON, Plane check, AC1/2/21/23), HANDOFF §3 derived values, src/server/{db,config,events,audit}.ts, server.ts, tests/core.test.ts.

- Plan says sync sets `changed_since_draft` when ticket `updated_at` is newer than the draft's `ticket_updated_at`; db.ts already has both columns (src/server/db.ts:6,11). Compared with Date.parse, only when a draft row exists; never cleared by Sync (redraft clears it, later phase).
- Plan says Plane check feeds drafting block; no storage exists. Stored in `settings` key `plane_check` (db.ts:27) so the API and draft phase read the last result; `draftBlockReason()` returns null before any check (tickets only exist after a Sync).
- HANDOFF "oldest wait first" needs a wait-start; the schema has none (db.ts tickets). domain.ts takes an optional `waitingSince`, falling back to `updatedAt`.
- Plan step 5 (Gitea PR/merged check in Sync) belongs to the PRs phase; Sync leaves a hook-free gap, noted in tasks of that phase already (gitea.ts).
- Auto-sync: config has `autoSync` (config.ts:17); server.ts has no sync wiring. Wiring added in server.ts; timer calls only `sync()`.
- No stub plane binary exists; tests use a node script via `PLANE_BIN`-style option on the Plane class (binary path injectable).
