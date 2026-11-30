- Amend entry in the plan equals the existing RECORD line 74 verbatim, so no amendment was needed. Check: read .agents/RECORD.md line 74.
- tests/ac-server.test.ts fails with 'server exited 1' with and without this change (pre-existing). Check: run it on origin/development.
- Existing test 'recovery and resume 7' asserted resume on an ended row gives 409; removed that assertion because the plan intentionally allows it.
- UI (End button, ended banner) is covered only by typecheck, not a rendered check. Check: manual check in tasks.md.
- Context pack: relaunchable's new same-ref busy guard also affects restart and any other caller; covered only by test 6 (resume path). Check: grep relaunchable callers in src/server/sessions.ts.

## Open review items (unproven, from correctness review)
- minor: `ended` row with `prompted=0` shows Resume, which returns 409 (resume falls through to restart). Likely unreachable for owner-ended sessions.
- minor: two fast End clicks both pass the live-handle check before `onExit`, giving a duplicate `session.end` audit and a second `kill()`. Status ends up correct.
- minor: the "Ended" banner also shows for sessions that exited by themselves with a PR; wording implies the owner ended it.
- unproven: a late hook event (Stop/UserPromptSubmit) after kill may overwrite `ended` in hooks.ts (update by sid with no status guard). Behavior predates this change.
