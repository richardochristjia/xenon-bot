## Draft

- [x] Rewrite `SYSTEM` in `src/server/draft.ts` for a plain-text brief (no skill or slash command, about 150 words: goal, relevant `file:line` and why, code versus ticket, open points)
- [x] Remove `skill` from `DraftResult`, `SCHEMA`, the label-block result, the `[Bug]` override and the `drafts` INSERT

## Runner and sessions

- [x] Replace `RunOpts.firstPrompt` with `prefill`, and drop the argv prompt in `src/server/runner.ts`
- [x] Add `sanitizeBrief()` (strip C0, DEL and C1 except `\n` and `\t`)
- [x] On the first `\x1b[?2004h`, write `/forge ` then the bracketed-paste brief once. Never write `\r`. Skip on resume. ~~Skip when trust-dialog text is seen~~ (cut, see plan.md Divergences)
- [x] In `src/server/sessions.ts`, `launch()` passes `prefill: "/forge " + prompt` and starts a fresh session as `waiting_on_you`

## Doctor, UI and fixture

- [x] Add the `worktree root trusted` check to `src/server/doctor.ts`, with an injectable `~/.claude.json` path
- [x] Drop the "Skill" row and field from `src/app/tickets/[ref]/page.tsx`
- [x] Drop `skill` and the skill banner text from `src/server/fixture.ts`

## Tests

- [x] Update `tests/draft.test.ts` (no skill, remove the `[Bug]` test, assert system prompt and schema)
- [x] Update `tests/sessions.test.ts` (argv, prefill order, no `\r`, sanitising, ~~trust skip~~ (cut), resume skip, write-once, status `waiting_on_you` then `working`)
- [x] Add trust-check cases to `tests/doctor.test.ts`

## Verification

- [x] AC1: a saved draft has no `skill`, and the schema has no `skill` property
- [x] AC2: `SYSTEM` asks for a plain-text brief with no skill names or slash commands
- [x] AC3: a label-block draft is still `needs_info` with its comment
- [x] AC4: a fresh launch passes no argv prompt, and `prefill` is `/forge <prompt>`
- [x] AC5: after `?2004h` the runner writes `/forge ` then the bracketed-paste brief, never `\r`
- [x] AC6: control characters are removed from the brief, except `\n` and `\t`
- [x] AC7: no prefill on resume (trust-dialog part cut, see plan.md Divergences)
- [x] AC8: a new session is `waiting_on_you` until `UserPromptSubmit`, then `working`
- [x] AC9: doctor trust check fails for an untrusted root and passes for a trusted root or a trusted parent
- [x] AC10: no "Skill" row on the ticket page, and `npm run lint && npm test && npm run build` pass
- [x] Record Updates: (1) review the complete implementation. (2a) If it matches the planned entries, add these exact lines to `.agents/RECORD.md`: `- (draft) The draft agent returns a plain-text brief that maps the ticket to the relevant code and never names a skill.` and `- (sessions) A new session starts with \`/forge\` and the drafted brief typed into Claude's input but not sent, so the human starts planning by submitting it.` (2b) If the implementation diverged, do not write a wrong entry. Report the divergence in the final summary instead.

## Manual checks

- [ ] manual: approve a real ticket on the server. The terminal shows `/forge …` unsent. Press Enter, and forge starts on the brief (needs real `claude` with the worktree root trusted)
