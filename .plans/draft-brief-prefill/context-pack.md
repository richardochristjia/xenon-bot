# Context pack

BASE: b39b97c (branch `draft-failure-notifications`)
CHANGED: 9 source/test files, +201/-31 (src and tests only; plan files and `.agents/RECORD.md` excluded)

## What this change does
Approving a ticket no longer sends `/forge <draft>` or `/diagnose-bug <draft>` as an argv prompt. The draft agent now returns a plain-text brief with no skill. The runner types `/forge ` and bracket-pastes the sanitised brief into claude's input box, and never sends Enter. A fresh session starts as `waiting_on_you` until the `UserPromptSubmit` hook fires. Doctor gains a `worktree root trusted` check.

## Files
- `src/server/draft.ts` — draft agent. `DraftResult` :8, `SCHEMA` :16, `SYSTEM` :27, `save()` :131. `skill` removed from all four and from the `[Bug]` override and INSERT.
- `src/server/runner.ts` — pty runner. `RunOpts.prefill` :11 replaces `firstPrompt`. Exported `sanitizeBrief` :37. Prefill logic in `HostRunner.start` :44-62.
- `src/server/sessions.ts` — `launch()` :104. Selects no skill, passes `prefill`, inserts and emits `waiting_on_you` for a fresh start.
- `src/server/doctor.ts` — new check at :26-34. Walks from `cfg.worktreeRoot` up through parents. Reads `env.CLAUDE_CONFIG ?? "~/.claude.json"`.
- `src/server/fixture.ts` — `FIXTURE_LINES` :86 and the fixture draft (~:103) lose `skill`.
- `src/app/tickets/[ref]/page.tsx` — draft type :14 and the "Skill" `dt`/`dd` pair (:167) removed.
- `tests/draft.test.ts`, `tests/sessions.test.ts`, `tests/doctor.test.ts` — see Test entry points.

## API contracts
- No HTTP route changes. The ticket detail response's `draft` object no longer has `skill`. Declared in `src/app/tickets/[ref]/page.tsx:14` and `src/server/fixture.ts` (~:103).
- Claude pty protocol: the first `\x1b[?2004h` (bracketed paste on) in pty output is the readiness signal, `runner.ts:39,55`. Writes are `/forge ` then `\x1b[200~<brief>\x1b[201~`.
- Hook: `UserPromptSubmit` sets status `working`, `src/server/hooks.ts:38`.
- Draft agent output schema: `src/server/draft.ts:16`. The `drafts.skill` column stays in SQLite and is nullable and unwritten.

## Test entry points
- `tests/draft.test.ts` — `npx vitest run tests/draft.test.ts`
- `tests/sessions.test.ts` (prefill block, hooks block) — `npx vitest run tests/sessions.test.ts`
- `tests/doctor.test.ts` — `npx vitest run tests/doctor.test.ts`
- Full gate: `npm run lint && npm test && npm run build`

## Acceptance criteria
1. A saved draft has no `skill` written, and the schema has no `skill` property. Check: `tests/draft.test.ts`.
2. The `SYSTEM` prompt tells the agent to return a plain-text brief with no skill names or slash commands. Check: `tests/draft.test.ts` asserts the options passed to the fake `query`.
3. A label-block draft is still `needs_info` with its comment. Check: the existing test passes.
4. A fresh launch passes no prompt in argv, and `prefill` is `/forge <draft prompt>`. Check: `tests/sessions.test.ts`.
5. After the fake pty emits `\x1b[?2004h`, the runner writes `/forge ` and then the bracketed-paste brief, and never writes `\r`. Check: `tests/sessions.test.ts`.
6. A brief containing `\x1b[201~\r` reaches the pty with the ESC and `\r` removed, and `\n`/`\t` kept. Check: unit test of `sanitizeBrief` plus the runner test.
7. No prefill is written when trust-dialog text arrives before `?2004h`, or on resume. Check: `tests/sessions.test.ts`.
8. A new session is `waiting_on_you` until a `UserPromptSubmit` hook arrives, then `working`. Check: `tests/sessions.test.ts`.
9. Doctor fails `worktree root trusted` for an untrusted root, and passes for a trusted root or a trusted parent. Check: `tests/doctor.test.ts`.
10. The ticket page has no "Skill" row, and `npm run lint`, `npm test` and `npm run build` pass.
11. manual: approve a real ticket on the server. The terminal shows `/forge …` unsent. Press Enter, and forge starts on the brief. Needs the real `claude` CLI with the worktree root trusted. Outside automated verification.

## Do not re-derive
- Known-broken, not part of this change: `tests/ac-server.test.ts` fails to start when another `next dev` holds the repo, and fails the same on the base (`risks.md`).
- `pending` in `runner.ts:49` is cleared on the first `?2004h` whether or not the prefill is written, so a trust dialog skips the prefill for the whole launch. This is deliberate (plan, `risks.md`).
- The prefill splits at the first space (`runner.ts:59`), so `/forge ` is typed and the rest is pasted. The prefill is always `/forge <prompt>`.
- A fresh `waiting_on_you` status triggers the "is waiting on you" notification for every new session (`src/server/notifications.ts:13`). Known, recorded in `risks.md`.
- The `[Bug]` title no longer picks `diagnose-bug`. That is intended (the human starts the skill).
- Sanitising is the security boundary against ticket text reaching the pty. It removes C0 except `\n` and `\t`, DEL and C1 (`runner.ts:37`).
- The `drafts.skill` column remains and tests may still insert a value into it.
- Probes (claude 2.1.325): `?2004h` arrives 280-420 ms after start. A brief over about 10 lines shows collapsed as `[Pasted text #1 +N lines]` and still submits in full.

## Diff
Not inline: the source and test diff is about 2,900 words, over the budget. Print it per group with the commands below.
- Draft: `git diff b39b97c...HEAD -- src/server/draft.ts tests/draft.test.ts`
- Runner and sessions: `git diff b39b97c...HEAD -- src/server/runner.ts src/server/sessions.ts tests/sessions.test.ts`
- Doctor: `git diff b39b97c...HEAD -- src/server/doctor.ts tests/doctor.test.ts`
- UI and fixture: `git diff b39b97c...HEAD -- "src/app/tickets/[ref]/page.tsx" src/server/fixture.ts`
