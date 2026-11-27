# Gap analysis (spec check)

AC1-AC27: all Met by tests or e2e (vitest 54 + 1, Playwright 10, lint clean), except as below.
Record: .agents/RECORD.md has the 21 planned entries, preamble verbatim, none stale. No new entries proposed.

## Gaps
- G1 (AC21): only "off by default" was tested; "when on, syncs on its interval and never drafts" had no test. FIXED: added test in tests/sync.test.ts.
- G2 (manual, 9 items in plan.md): need real Plane/Gitea/Claude/server. Left open, not code gaps.
- G3 (recorded divergences, not gaps): Projects CRUD/settings PUT not built, "Latest from Plane" uses updatedAt, Settings read-only for projects/maxConcurrent, theme in localStorage.
