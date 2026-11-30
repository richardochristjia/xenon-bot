# Correctness review: draft-no-questions

Range: `git diff main...draft-no-questions` (2 build commits, per context-pack.md orchestrator note).

## Result
No critical, must-fix or minor findings proven.

## Evidence (real runs on branch draft-no-questions)
- `npx vitest run`: 8 files, 121 tests pass (includes new "asks no questions" test, label-rule `open_questions: "[]"` assertion, materials tests). AC1-4.
- `npx tsc --noEmit`: exit 0 (AC5 type check, field gone from `Detail`, `DraftResult`).
- `npx next build`: succeeds (AC6).
- Repo grep (`open_?questions|open question|open point`, excluding docs/.plans/.taste-skill): only `db.ts:14` (column def), `draft.ts:193` (writes literal '[]'), `fixture.ts:163` ('[]'), tests, and an unrelated RECORD.md line 36. No reader in `src/app` (AC5). `sessions.ts` approve/launch select only `model, prompt` / `*` and use `d.prompt`; the `/forge` brief is `/forge ${d.prompt}` and never touches open_questions. `api.ts`, `tickets.ts` (SELECT * passthrough) and `sync.ts` do not read the field.
- DB: `INSERT ... VALUES (?,?,?,?,'[]',?,?,?,?,?,?)` has 11 placeholders-or-literals for 11 columns; exercised by passing tests against a real (in-memory) schema.

## Unproven / not run
- AC7 (manual): model may still slip questions into brief text; needs a real draft run. Not run here (no live Plane/agent).
- Old rows with non-empty `open_questions` are still returned in the `/api/tickets/:ref` JSON (SELECT *), just not rendered; harmless, no test needed.
- `page.tsx:95` still says "Xenon drafted clarifying questions for Plane." for `needs_info` unclear state. That is the Plane comment to the ticket author, which plan.md keeps. Wording only, not a defect.
