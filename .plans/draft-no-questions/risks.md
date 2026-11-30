- tests/ac-server.test.ts leaves a detached `tsx server.ts` (Next dev lock) running after a run; the next `npm test` then fails with "Another next dev server is already running". Check: `pkill -f "loader.mjs server.ts"` before re-running tests.
- The model may still slip questions into brief text despite "Do not ask questions" (src/server/draft.ts SYSTEM). Check: draft a real ticket and read the /forge brief (manual AC7).
- Branch `draft-no-questions` has no commits of its own: its tip (de8f765) is the parent of the work, which sits on `main` (533cbc0, def874a). `git diff main...draft-no-questions` is empty. The context pack diffs `de8f765...main`; the review and the PR must use that range or the work must be moved onto the branch first.

- Resolved by orchestrator: build commits were moved from local `main` onto `draft-no-questions`; local `main` reset to origin/main (de8f765). Nothing was pushed.

- Review (correctness): no defects found; only AC7 (real draft run, model may still ask questions in brief text) remains unverified.
