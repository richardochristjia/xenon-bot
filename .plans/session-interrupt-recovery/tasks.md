## Prompted flag
- [x] Append migration to `src/server/db.ts`: add `sessions.prompted` (default 0), backfill `prompted = 1 WHERE last_event IS NOT NULL`
- [x] Set `prompted = 1` on `UserPromptSubmit` in `Hooks.handle` (`src/server/hooks.ts`)

## Resume logic
- [x] `Sessions.resume`: accept `failed|interrupted`; prompted → `launch(ref, wt, sid)`; not prompted → old row `ended`, fresh `launch(ref, wt)`
- [x] `Sessions.restart` (Start over): accept `failed|interrupted`, set old row `ended`
- [x] `Sessions.launch` on resume: status `waiting_on_you`; milestone becomes `planning` only when it was `failed`

## Boot
- [x] `Sessions.recover`: mark rows interrupted, then oldest first: if a slot is free, emit `session.recovered {id, resumed: true}` and resume (in try/catch); otherwise emit `resumed: false`; then `startNext()`
- [x] `Notifications`: handle `session.recovered` (one row per session; seed `last` so the resume's `waiting_on_you` does not add a second row)
- [x] `server.ts`: construct `Notifications` before `sessions.recover()`

## UI
- [x] Session page banner for `failed` and `interrupted`: Resume (primary, POST resume) and Start over (POST restart), plus terminal history; terminal end line "Session interrupted."
- [x] `StatusChip` in `src/components/ui.tsx`: an `interrupted` branch
- [x] Fixture: add `S11` (interrupted) to `SCENARIOS` and `fixtureState`; `fixtureApi` returns ok for session resume/restart POSTs if they reach it

## Tests
- [x] `tests/sessions.test.ts`: cases 1–9 from the spec's Test Strategies table; rewrite the existing "recovery" and "skips the prefill on resume" tests
- [x] `tests/milestones.test.ts`: exactly one notification per interrupted session after `recover()`
- [x] `e2e/app.spec.ts`: add `S11` to the scenario loop; S7 and S11 show the Resume and Start over buttons

## Verification
- [x] AC1: after `recover()`, prompted interrupted rows respawn with `--resume <sid>` up to `maxConcurrent`, then queued tickets fill the free slots
- [x] AC2: resuming a row that was never prompted spawns `--session-id` with the `/forge` prefill, never `--resume`; the old row is `ended`
- [x] AC3: `POST /resume` returns 200 on `failed`/`interrupted`, 409 on live or `ended` rows and when no slot is free
- [x] AC4: a resumed session is `waiting_on_you`; `shipping` milestone is kept; `failed` becomes `planning`
- [x] AC5: exactly one notification per interrupted session at boot ("resumed after server restart" / "interrupted by server restart")
- [x] AC6: fixture e2e S7 and S11 show the Resume and Start over buttons
- [ ] AC7: `npm test`, `npm run lint`, `npm run e2e` and `npm run build` pass (open: in-repo `npm test` and `npm run e2e` blocked by the pid 88395 dev server on port 4600; both pass in a scratch copy on port 4611; lint and build pass)
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned Record Updates in plan.md, append those exact three `(sessions)` entries to `.agents/RECORD.md`; (2b) if the implementation diverged, do not write a wrong entry, and report the divergence in the final summary

## Manual checks
- [ ] manual: approve a ticket, submit the brief, wait for one reply, restart the server; the same tab shows the earlier conversation as "Waiting on you"
- [ ] manual: approve a ticket, leave the brief unsent, restart the server; the tab shows a fresh `/forge` prefill, not Failed
- [ ] manual: press Ctrl‑C twice in a session's terminal (Failed), click Resume; the conversation continues
- [ ] manual: a resumed interactive `claude` idles at its prompt (not probed; needs a paid call)
