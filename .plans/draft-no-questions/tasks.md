## Draft agent
- [x] `SYSTEM` in `src/server/draft.ts`: drop "open points", add "do not ask questions", unavailable materials named in the brief
- [x] `materials()` text: replace both "open point" phrases with "say so in the brief" wording
- [x] Remove `openQuestions` from `SCHEMA`, `DraftResult` and the label-rule draft; `save()` writes `"[]"` to `open_questions`

## Ticket page and fixture
- [x] Remove `open_questions` from `Detail`, the `questions` parse and the callout in `src/app/tickets/[ref]/page.tsx`
- [x] Drop the sample question in `src/server/fixture.ts:163`

## Tests
- [x] Update `tests/draft.test.ts` fake result and the "raise these as open points" assertion
- [x] Add tests: schema has no `openQuestions`; system prompt has no "open point" and says not to ask questions; view-failure text has no "open point"; label-rule row stores `"[]"`

## Verification
- [x] AC1: draft output schema has no `openQuestions` in `properties` or `required`
- [x] AC2: system prompt has no "open point" wording, tells the agent not to ask questions, names no skill or slash command
- [x] AC3: unavailable materials (page failure and view failure) appear as statements with no "open point" wording
- [x] AC4: label-rule block saves `needs_info` with its comment and `open_questions` = `"[]"`
- [x] AC5: ticket page reads no `open_questions` and shows no callout (type check passes, grep of `src/app` is clean)
- [x] AC6: `npm test`, `npm run lint` and `npm run build` pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned entry, add this exact line to the end of the entry list in `.agents/RECORD.md` (before the closing `---`): `- (draft) The draft agent never asks questions, and clarifying questions are left to `/forge` in the session.`; (2b) if the implementation diverged, do not write a wrong entry and surface the divergence in the final summary instead

## Manual checks
- [ ] manual: draft a real ticket in the running app, approve it, and confirm the prefilled `/forge` brief in the session terminal has no questions or open-points section
