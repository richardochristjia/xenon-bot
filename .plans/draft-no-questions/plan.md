# Draft leaves all questions to forge

Tier M (see `tier.md`): 3 source files plus one test file, no sensitive path.

## Problem

A drafted brief asks open questions twice: its text ends with "open points" (system prompt, `src/server/draft.ts:37`) and the structured `openQuestions` array shows as an "Open question" callout on the ticket page (`src/app/tickets/[ref]/page.tsx:172`). Approving types `/forge <brief>` into the session (`src/server/sessions.ts:113`), and forge asks them again, this time with the human present to answer. The draft agent is read-only and cannot talk to anyone, so its questions are noise that duplicates forge.

## Solution

- The draft agent maps the ticket to the code and asks nothing. Every clarifying question belongs to `/forge` in the session.
- A ticket with gaps still drafts as a brief (`kind: "prompt"`). `needs_info` stays reserved for blocked tickets (no label, several labels, title only), and its `planeComment` for the ticket author is unchanged.
- Ticket materials that could not be fetched are named in the brief as plain facts ("could not open X"), not as questions or open points.
- `openQuestions` leaves the output schema, the `DraftResult` type and the UI. The SQLite `open_questions` column stays (no migration); `save()` writes `"[]"` into it. Old rows with questions are no longer read.
- The system prompt must still not name any skill or slash command (existing test, `tests/draft.test.ts:73-74`), so it says "do not ask questions" without mentioning forge.
- Keep the phrase "read them before drafting, cite their paths" in the system prompt (asserted at `tests/draft.test.ts:272`).
- Leave `docs/design/` and `.taste-skill/` untouched (historical references and a test copy).

## Files

- `src/server/draft.ts` — `SYSTEM`: drop "open points" from the brief outline, add an explicit "do not ask questions", and change "raise any unavailable ones as open points" to "name any unavailable ones in the brief". `materials()`: change "Raise this as an open point." to say so in the brief, and "Unavailable (raise these as open points):" to e.g. "Unavailable (say so in the brief):". `SCHEMA` and `DraftResult`: remove `openQuestions`. Label-rule path in `draft()`: stop setting `openQuestions`. `save()`: write the literal `"[]"` to `open_questions`.
- `src/app/tickets/[ref]/page.tsx` — remove `open_questions` from the `Detail.draft` type, the `questions` parse at line 90 and the callout at line 172.
- `src/server/fixture.ts` — drop the `open_questions` sample question at line 163 (set it to `"[]"` or remove the key if the insert allows it).
- `tests/draft.test.ts` — update the `openQuestions` fake result (line 18), the "raise these as open points" assertion (line 293), and add the new assertions below.
- `.agents/RECORD.md` — add the Record entry at the end (see tasks).

## Acceptance criteria

1. The draft output schema has no `openQuestions` in `properties` or `required`. Check: test on `outputFormat.schema`.
2. The draft system prompt contains no "open point" wording and tells the agent not to ask questions, and still does not name a skill or slash command. Check: test on `options.systemPrompt`.
3. Unavailable ticket materials appear in the agent prompt as statements asking the brief to say so, with no "open point" wording, for both a page failure and a whole-view failure. Check: tests at `tests/draft.test.ts:290-300`.
4. A label-rule block still saves `needs_info` with its comment and `open_questions` = `"[]"`. Check: test on the saved row.
5. The ticket page renders no open-questions callout for any draft, including an old row with a non-empty `open_questions`. Check: `npm run lint` (type check) passes with the field removed from `Detail`, and grep shows no `open_questions` read in `src/app`.
6. `npm test`, `npm run lint` and `npm run build` pass.
7. manual: draft a real ticket in the running app, approve it, and confirm the `/forge` brief prefilled in the session terminal has no questions or open-points section.

## Risks

- The model may still slip questions into the brief text. Mitigation: explicit "do not ask questions" in `SYSTEM`; criterion 7 checks a real run.
- A remaining reader of `openQuestions` breaks the type check. `npm run lint` catches it.
- Removing the key from the fixture insert could break the insert if the column list is fixed; prefer `"[]"` if unsure.

## Test plan

- `tests/draft.test.ts`: schema has no `openQuestions`; system prompt has no "open point" and says not to ask questions; materials text for page-unavailable and view-failure cases; label-rule row stores `"[]"`.
- Run: `npm test`, `npm run lint`, `npm run build`.
