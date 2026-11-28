# Draft brief, typed into the session but not sent (Tier M)

## Problem

Approving a ticket starts `claude` with `/forge <draft>` or `/diagnose-bug <draft>` as an argv first prompt that is sent straight away (`src/server/sessions.ts:116`, `src/server/runner.ts:42`). The draft agent picks the skill (`src/server/draft.ts:27`, schema field `skill`), and a `[Bug]` title forces `diagnose-bug` (`draft.ts` `save()`). The owner wants the draft to be a plain-text brief that compares the ticket to the codebase, and wants to start `/forge` by hand.

## Solution

- The draft agent returns a plain-text brief, about 150 words, with no skill names and no slash commands. It covers: the goal in the ticket's terms; the relevant code as `file:line` with why each matters; what the code already does versus what the ticket asks; open points.
- The `skill` field is removed from the draft schema, the `DraftResult` type, the label-block path and the `[Bug]` override. The `drafts.skill` column stays in SQLite but is no longer written, so no migration is needed. `model` and `confidence` stay.
- On a fresh launch, the runner types `/forge ` and then pastes the brief into Claude's input box, but never sends `\r`. Pressing Enter is the human's trigger. The human may backspace `/forge ` and type another command.
  - Readiness signal: the first `\x1b[?2004h` (bracketed paste on) in the pty output. Then `write("/forge ")` and `write("\x1b[200~" + brief + "\x1b[201~")`.
  - Sanitise the brief first: remove every C0 control character and DEL except `\n` and `\t`. This removes ESC, so a ticket cannot close the paste early and submit itself. Also remove C1 (`\x80-\x9f`).
  - Skip the prefill if the folder-trust dialog is on screen (the accumulated output contains `trust this folder`, case-insensitive), because that dialog also sends `?2004h`. Skip it on `resume`.
  - The prefill is written once per launch.
- A new session starts with status `waiting_on_you`, not `working`. The existing `UserPromptSubmit` hook (`src/server/hooks.ts:38`) sets `working` when the human presses Enter. The milestone stays `planning`.
- `doctor` gains a check, `worktree root trusted`. It reads `~/.claude.json` `projects` and passes when `expandHome(cfg.worktreeRoot)` or any parent folder has `hasTrustDialogAccepted: true`. Hint: `run \`claude\` once in <worktreeRoot> and accept the trust prompt, so sessions start without the dialog`. The path to `~/.claude.json` must be injectable for tests (follow the existing env-stub pattern, e.g. a `CLAUDE_CONFIG` env override or a parameter).
- The ticket page drops the "Skill" row. The fixture drops `skill`, and its banner line no longer names a skill.

## Files

- `src/server/draft.ts`: new `SYSTEM` prompt for the brief (no skill or slash command, about 150 words, the four parts above). Remove `skill` from `DraftResult`, `SCHEMA` and `required`, the label-block result, the `[Bug]` override in `save()`, and the `INSERT` column list.
- `src/server/runner.ts`: `RunOpts.firstPrompt` becomes `prefill?: string`. Argv for a fresh start ends at `-n <ref>` with no prompt. Add an exported `sanitizeBrief()` and the prefill logic in `HostRunner.start`.
- `src/server/sessions.ts`: the `launch()` select drops `skill`. It passes `prefill: "/forge " + d.prompt` when not resuming. The inserted session status and the emitted `session.status` are `waiting_on_you` for a fresh start. A resume keeps `working`.
- `src/server/doctor.ts`: add the `worktree root trusted` check.
- `src/server/fixture.ts`: drop `skill` from fixture drafts, and change the banner line at `FIXTURE_LINES`.
- `src/app/tickets/[ref]/page.tsx`: drop the `skill` field from the draft type and the "Skill" `dt`/`dd` pair.
- `tests/draft.test.ts`, `tests/sessions.test.ts`, `tests/doctor.test.ts`: see the test plan.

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
11. manual: approve a real ticket on the server. The terminal shows `/forge …` unsent. Press Enter, and forge starts on the brief. Needs the real `claude` CLI with the worktree root trusted.

## Risks

- A Claude Code update changes how the input box starts up, for example it stops sending `?2004h`. Then nothing is prefilled and the session sits idle. The human can still type, and the brief is on the ticket page. Mitigation: the runner tests pin the sequence, and the manual check catches regressions.
- An untrusted worktree root means the dialog shows and the prefill is skipped. The doctor check surfaces this.
- A brief over about 10 lines shows collapsed as `[Pasted text #1 +N lines]` in the terminal. It still submits in full (probed). The brief is edited on the ticket page before Approve.
- Ticket text is untrusted and flows through the model into the pty. Sanitising is the boundary. Do not weaken it.
- Probes (claude 2.1.325, node-pty): single-line and 3-line prefill show in the box unsent. A 12-line prefill collapses, and Enter submits `/forge` plus all 12 lines (captured by a blocking `UserPromptSubmit` hook). `?2004h` arrives after 280–420 ms. An untrusted folder shows the trust dialog, which also sends `?2004h`. A subfolder of a trusted folder shows no dialog.

## Test plan

- `tests/draft.test.ts`: the `result()` helper drops `skill`. Remove the `[Bug]` override test. Assert no `skill` is written, and assert the system prompt and schema.
- `tests/sessions.test.ts`: argv at line 98 has no trailing prompt. New fake-pty tests for the prefill write order, no `\r`, sanitising, the trust-dialog skip, resume skip and write-once. Session status `waiting_on_you` then `working` through the hook path. Drafts inserted at line 49 may keep the `skill` column value (still nullable).
- `tests/doctor.test.ts`: three cases for the trust check, using a temp `~/.claude.json` stand-in.
- Run: `npm run lint && npm test && npm run build`.

## Divergences

- The trust-dialog prefill skip was cut. With real claude 2.1.325 in an untrusted dir, `?2004h` arrives before the dialog is drawn and its words are split by cursor-move codes, so `trust this folder` never matched; the prefill is typed into the dialog, which is harmless (stays on "No, exit", no Enter) and loses only the prefill, and doctor's `worktree root trusted` check flags the root. AC7 now covers only resume.
