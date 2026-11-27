# Check 3: Draft agent and gate 1

Read: plan.md (Draft, Label rule, Write-back, AC2-5/7/15/23), HANDOFF §10 routes, src/server/{sync,plane,db,events,audit}.ts, server.ts, node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts (Options, SDKResultSuccess).
- Plan says install claude-agent-sdk in the phase that imports it; network works, installed ^0.3.332. `query()` takes `{prompt, options}` and returns an async iterable ending in a `result` message with `structured_output` (sdk.d.ts:3664, 6593). Draft takes an injectable `queryFn` so tests never touch the SDK.
- Plan says the draft agent is limited to Read/Grep/Glob; the SDK's `allowedTools` only auto-allows (sdk.d.ts:2147), `tools` restricts availability (sdk.d.ts:48). Set both to the three tools, plus `permissionMode: "dontAsk"`, so nothing else can run.
- Plan lists draft events `draft.progress`/`draft.ready`; the bus has no such types, they are plain strings (events.ts:4). Fine.
- Plan needs_info drafts record a block kind (`no_label`/`multiple_labels`) but drafts has no column (db.ts:8). Added migration 2 with `block_kind`.
- Plane wrapper has only read methods (plane.ts:36); added `state()` and `comment()` (temp file, `--body-file`). Writes go through Writeback only, never from Sync or Draft (AC7).
- Plan says draft/approve must honour the Plane check; Sync.draftBlockReason() already exists (sync.ts:70). Draft and the routes return 409 with the reason. Approve itself is the next phase.
- Plan's ticket routes live in api.ts (notifications phase); added the Gate 1 routes now in src/server/tickets.ts, wired from server.ts, and api.ts will import nothing from it.
- Redraft clears `changed_since_draft` (sync.ts never clears it), so draft() resets it when saving.
