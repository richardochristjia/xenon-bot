# Session interrupt recovery

Tier L. It changes the `/api/sessions/:id/resume` rules and a flow the user can see: the Failed banner and what happens at boot.

## Problem

- **Server restart:** at boot, `Sessions.recover()` (`src/server/sessions.ts`) marks every session that was running as `interrupted`.
  - Nothing in the UI calls `POST /api/sessions/:id/resume`.
  - The session page shows "Session ended." and the ticket stays in milestone `planning` with no action available.
- **Queue stalls:** `startNext()` only runs from `onExit`. After a restart nothing is running, so queued tickets never start.
- **Ctrl‑C, `/exit` or a crash:** the pty exits without a PR, so the row becomes `failed`. The only option is "Restart session", which starts a new conversation and pastes the `/forge` brief again. All planning is lost.
- **Resume can fail on new sessions:** new sessions start with the brief prefilled but unsent, so Claude has no conversation for them yet. `claude --resume <sid>` then exits 1 with `No conversation found with session ID: <sid>`, and `onExit` marks the ticket failed.
- **Resume overwrites state:** `launch()` sets status `working` and milestone `planning` without checking anything, which overwrites `shipping`.

## Solution

- **Prompted flag:** a new `sessions.prompted` column is set by the first `UserPromptSubmit` hook. It means "Claude has a conversation for this sid".
- **Resume** accepts `failed` and `interrupted` rows.
  - When prompted: relaunch with `claude --resume <sid>`.
  - When not prompted: launch fresh with a new row and the `/forge` prefill, and close the old row.
- **Boot:** recovery marks rows `interrupted`, auto-resumes them oldest first up to `maxConcurrent`, then runs `startNext()`.
  - Rows left over stay `interrupted` and show a Resume button.
- **Banner:** the session page shows it for both `failed` and `interrupted`. **Resume** is the primary button and **Start over** (the existing restart) is secondary.
- **Resumed status:** a resumed session starts as `waiting_on_you`. The milestone becomes `planning` only if it was `failed`; otherwise it is kept.
- **Notification:** each interrupted session gets exactly one per restart, either "resumed after server restart" or "interrupted by server restart". In `server.ts`, Notifications is created before recovery runs.

## Phases

1. **Prompted flag.**
   - Migration: `ALTER TABLE sessions ADD COLUMN prompted INTEGER NOT NULL DEFAULT 0; UPDATE sessions SET prompted = 1 WHERE last_event IS NOT NULL;`
   - `Hooks.handle` sets `prompted = 1` on `UserPromptSubmit`.
2. **Resume logic** in `Sessions`:
   - `resume(sid)` accepts `failed|interrupted` and branches on `prompted`.
   - `restart(sid)` (Start over) accepts `failed|interrupted`.
   - `launch()` on resume sets `waiting_on_you` and the guarded milestone.
   - A superseded row is set to `ended`.
3. **Boot.**
   - `recover()` marks rows and auto-resumes up to the cap, then calls `startNext()`.
   - `recover()` emits a `session.recovered` event with `{ id, resumed }`, which Notifications turns into one row.
   - `server.ts` builds `Notifications` before calling `recover()`.
4. **UI.**
   - The session page banner and the terminal end line handle `interrupted`.
   - `StatusChip` shows "Interrupted".
   - Add fixture scenario `S11` (interrupted). `S7` already covers failed.
   - e2e: add `S11` to the scenario loop and assert both buttons for `S7` and `S11`.
5. **Tests**, then update the Record.

## Acceptance Criteria

Automated:
1. After `recover()`, prompted interrupted rows respawn with `--resume <sid>`, up to `maxConcurrent`. Queued tickets then fill the remaining slots.
2. Resuming a row that was never prompted spawns `--session-id <new uuid>` with the `/forge` prefill and never spawns `--resume`. The old row ends up `ended`.
3. `POST /api/sessions/:id/resume` returns 200 on `failed` and `interrupted`, and 409 on a live (`working|waiting_on_you|idle`) or `ended` row. It also returns 409 when no slot is free.
4. A resumed session's status is `waiting_on_you`, and a `shipping` milestone stays `shipping`. A `failed` milestone becomes `planning`.
5. Exactly one notification is written per interrupted session at boot, with the text "resumed after server restart" or "interrupted by server restart".
6. In the fixture e2e, `S7` (failed) and `S11` (interrupted) show the "Resume" and "Start over" buttons on the session page.
7. `npm test`, `npm run lint`, `npm run e2e` and `npm run build` all pass.

Manual:
- manual: a real restart resumes the conversation. Steps:
  1. Approve a ticket and submit the brief.
  2. Wait for one reply.
  3. Stop and start the server.
  4. Check that the same ticket's tab shows the earlier conversation with the status "Waiting on you".
- manual: an unsent brief survives a restart.
  1. Approve a ticket and do not submit the brief.
  2. Restart the server.
  3. Check that the tab shows a fresh `/forge` prefill and is not Failed.
- manual: Ctrl‑C during a session can be resumed.
  1. Press Ctrl‑C twice in a session's terminal, which leads to Failed.
  2. Click Resume.
  3. Check that the conversation continues.
- manual: a resumed interactive `claude` idles at its prompt. This was not probed, because it needs a paid model call. If it starts working on its own, the first hook sets `working`, which is still correct.

## Dialectical Outcomes (Why)

- **Auto-resume at boot (user chose 1A).**
  - Rejected B, a manual Resume where the row holds its slot: it needs a new Dismiss action and blocks slots until the user acts.
  - Rejected C, a manual Resume where the queue goes first: half-planned work loses its slot to new tickets.
  - A restart is usually a deploy, not a decision to stop work.
  - Cost: the server spawns ptys at boot. A resume makes no model call until the user types (unconfirmed, see the manual checks).
- **Resume plus Start over on Failed (user chose 2A).**
  - An accidental Ctrl‑C must not lose the conversation, but starting clean is still needed after a bad plan.
  - Rejected B, Resume only: it makes starting over a manual `/clear`.
  - Rejected C, keeping things as they are: it still loses the conversation.
- **How "has a conversation" is decided.** Only the `prompted` flag set on `UserPromptSubmit` is used.
  - Rejected `last_event IS NOT NULL` at runtime: a `Notification` hook can fire before any prompt.
  - Rejected scraping "No conversation found" from the output: fragile and racy.
  - Rejected checking for the transcript file at `~/.claude/projects/<encoded cwd>/<sid>.jsonl`: the path encoding is Claude's internal detail.
  - The backfill uses `last_event` only once, for rows created before the column existed. Those rows date from before the brief prefill, when the brief was sent automatically, so they are nearly all prompted.
- **Fallback is a new row, not the same sid with `--session-id`.** It reuses the existing restart path, which keeps the code small and avoids any question of whether Claude accepts the reused id. The old row is set `ended` so only one row per ticket can be resumed.
- **Status on resume is `waiting_on_you`.** An interactive resume waits for input, and no hook fires until the user types, so `working` would be a lie.

## Relevant Files (Where)

- `src/server/db.ts`: append a migration to `MIGRATIONS`.
- `src/server/hooks.ts`: set `prompted` on `UserPromptSubmit`.
- `src/server/sessions.ts`: `launch`, `resume`, `restart`, `recover`, and a new private `resumable(sid)` helper if that helps.
- `src/server/notifications.ts`: handle `session.recovered`.
- `server.ts` (repo root): construct `Notifications` before calling `sessions.recover()`.
- `src/app/sessions/[ref]/page.tsx`: the banner and the terminal end line.
- `src/components/ui.tsx`: an `interrupted` branch in `StatusChip`.
- `src/server/fixture.ts`: add `S11` to `SCENARIOS` and `fixtureState`.
- `e2e/app.spec.ts`: add `S11` to the scenario loop at line 155, and add button assertions.
- `tests/sessions.test.ts`: recovery and resume cases.
- `tests/milestones.test.ts`: the notification case, next to "one notification per waiting_on_you".
- `.agents/RECORD.md`: three entries at the end.

## Key Code Context (What)

`src/server/sessions.ts`, the current launch, resume and recover code:

```ts
const RUNNING = "('working','waiting_on_you','idle')";

private launch(ref: string, wt: string, resumeSid?: string): string {
  const d = this.db.prepare("SELECT model, prompt FROM drafts WHERE ref = ?").get(ref) as any;
  const used = new Set((this.db.prepare(`SELECT slot FROM sessions WHERE status IN ${RUNNING}`).all() as any[]).map((r) => r.slot));
  let slot = 1;
  while (used.has(slot)) slot++;
  const sid = resumeSid ?? randomUUID(), token = randomBytes(24).toString("base64url"), now = new Date().toISOString();
  const status = resumeSid ? "working" : "waiting_on_you";
  if (resumeSid) this.db.prepare("UPDATE sessions SET status='working', slot=?, hook_token=?, ended_at=NULL, current_tool=NULL WHERE id=?").run(slot, token, sid);
  else this.db.prepare("INSERT INTO sessions (id, ref, slot, status, hook_token, worktree, started_at) VALUES (?,?,?,?,?,?,?)").run(sid, ref, slot, status, token, wt, now);
  this.db.prepare("UPDATE tickets SET milestone='planning', queue_position=NULL WHERE ref=?").run(ref);
  const settingsPath = writeSettings(join(this.o.dataDir, "sessions"), sid, token, this.o.port);
  const h = this.runner.start({ sid, cwd: wt, settingsPath, model: d.model ?? "sonnet", ref, resume: !!resumeSid,
    prefill: resumeSid ? undefined : `/forge ${d.prompt}` }, (code) => this.onExit(sid, code));
  // ... live map, onData preview, audit, emit session.status
}

recover() {
  this.db.prepare(`UPDATE sessions SET status='interrupted', ended_at=? WHERE status IN ${RUNNING}`).run(new Date().toISOString());
}
restart(sid: string): Res {
  const s = this.db.prepare("SELECT ref, worktree, status FROM sessions WHERE id = ?").get(sid) as any;
  if (!s) return { status: 404, body: { error: "not_found" } };
  if (s.status !== "failed" || this.running() >= this.cfg.maxConcurrent) return { status: 409, body: { error: "not restartable" } };
  return { status: 200, body: { sessionId: this.launch(s.ref, s.worktree) } };
}
resume(sid: string): Res {
  // same shape, requires status 'interrupted', calls this.launch(s.ref, s.worktree, sid)
}
```

`onExit`: when there is no PR and the milestone is not `done`, it sets the row to `failed` and the ticket milestone to `failed`, emits `session.ended {failed}`, then calls `startNext()`.

`src/server/hooks.ts`, inside `handle`:

```ts
if (ev === "UserPromptSubmit") status = "working";
...
this.db.prepare("UPDATE sessions SET status = ?, current_tool = ?, last_event = ? WHERE id = ?").run(status, tool, ev, sid);
```

`server.ts`, the current order, which loses events emitted during recovery:

```ts
const sessions = new Sessions(db, cfg, sync, writeback, new HostRunner(spawn as never), bus, { ... });
sessions.recover();
const hooks = new Hooks(db, bus);
...
const notes = new Notifications(db, bus);
```

`src/server/notifications.ts`: the pattern to extend.

```ts
else if (e.type === "session.ended" && e.failed) this.add("error", this.ref(e.id), "session ended without a PR");
```

`src/app/sessions/[ref]/page.tsx`, the current banner, which only covers failed:

```tsx
{status === "failed" && (
  <div className="banner bad" role="alert">
    <b>Failed · ended without a PR</b> <span className="mono ellipsis">{cur.lastOutputLine}</span><span style={{ flex: 1 }} />
    <button type="button" className="btn strong" onClick={() => void post(`/api/sessions/${cur.id}/restart`)}>Restart session</button>
    <button type="button" className="btn" onClick={() => setHist(!hist)}>Open terminal history</button>
  </div>
)}
```

The tab list shows the newest row per ticket. `Session.status` in `src/lib/store.tsx` already includes `"interrupted"`.

`src/server/fixture.ts`: `export const SCENARIOS = ["S1", ..., "S10"] as const;`, and `case "S7": s.sessions[0].status = "failed"; s.tickets[1].milestone = "failed"; break;`.

## Implementation Algorithm (How)

**Migration** (appended to `MIGRATIONS`, which runs in a transaction):
```sql
ALTER TABLE sessions ADD COLUMN prompted INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET prompted = 1 WHERE last_event IS NOT NULL;
```

**Hooks:** when `ev === "UserPromptSubmit"`, the update also sets `prompted = 1`. A second UPDATE or a conditional column both work.

**`resume(sid)`:**
1. Load the row: `ref, worktree, status, prompted`. Return 404 if it is missing.
2. Return 409 `not resumable` if the status is not in (`failed`, `interrupted`), or if `running() >= maxConcurrent`.
3. If `prompted`, return 200 `{ sessionId: launch(ref, worktree, sid) }`, which is the `--resume` path.
4. Otherwise:
   - Set the old row to `status='ended'`, keeping `ended_at` and setting it if null.
   - Return 200 `{ sessionId: launch(ref, worktree) }`, which is a fresh launch with the prefill.

**`restart(sid)`** (Start over): the same guard, but the status may be `failed` or `interrupted`. Set the old row to `ended`, then `launch(ref, worktree)`.

**`launch` on resume:**
- The status is `waiting_on_you`, both in the UPDATE and in the emitted `session.status`.
- Ticket update:
  - On resume: `UPDATE tickets SET milestone = CASE WHEN milestone = 'failed' THEN 'planning' ELSE milestone END, queue_position = NULL WHERE ref = ?`
  - On a fresh launch: keep the current `milestone='planning'`.

**`recover()`:**
1. `now = ISO`. Select the ids of rows `WHERE status IN RUNNING ORDER BY started_at`, then UPDATE those rows to `interrupted, ended_at = now`.
2. For each id, in order:
   - If `running() < maxConcurrent` and `resume(id).status === 200`, set `resumed = true`; otherwise `resumed = false`.
   - Emit `{ type: "session.recovered", id: <the original row id>, resumed }`.
   - When the fallback created a new row, the original id still resolves to the same ref, so the notification ref is correct.
3. `void this.startNext()`.
- Wrap each resume in try/catch. A failure such as a missing worktree emits `resumed: false` and must not crash boot.

**Notifications:** handle `session.recovered`:
- `resumed: true`: `add("waiting", ref, "resumed after server restart")`
- `resumed: false`: `add("error", ref, "interrupted by server restart")`

Exactly one row per event. Do not add any other row for recovery. The normal `waiting_on_you` notification from the `session.status` emit inside `launch` would make a second one. Suppress it for recovered resumes:
- Have `recover` emit `session.recovered` **before** `resume`.
- In the handler, seed `this.last.set(id, "waiting_on_you")` so the following `waiting_on_you` status does not add a row.
- This works for the `--resume` path, where the sid is unchanged.
- For the fallback path the new row has a new sid, so its `waiting_on_you` would still notify. Accept that for the fallback, or seed it too if the new sid is known. The test checks the prompted path for exactly one row.
- With this order, `resumed` must be decided before the event fires. Check `running() < maxConcurrent` and the status first, emit, then call `resume`. If `resume` then throws, emit nothing more.

**`server.ts`:** move `const notes = new Notifications(db, bus);` above `sessions.recover();`. Keep `hooks` and everything else as they are.

**UI:**
- Banner condition: `status === "failed" || status === "interrupted"`.
- Title: "Failed · ended without a PR" or "Interrupted · server restarted".
- Buttons:
  - `Resume` (`btn strong`) calls `POST /api/sessions/:id/resume`.
  - `Start over` (`btn`) calls `POST /api/sessions/:id/restart`.
  - Keep "Open terminal history".
- Terminal end line: add "Session interrupted." for `interrupted`.
- `StatusChip`: `interrupted` renders `<span className="chip failed"><i className="dot" />Interrupted</span>`, or reuses an existing amber class if there is one. Do not add new CSS unless needed.

**Fixture:**
- Add `"S11"` to `SCENARIOS`.
- `case "S11": s.sessions[0].status = "interrupted"; break;`. The ticket milestone stays `planning`.
- `fixtureApi`: if a POST to `/api/sessions/:id/(resume|restart)` reaches the fixture, return `ok({ sessionId: id })`. Otherwise the e2e only asserts that the buttons are visible.

## Anti-Goals (Out of Scope)

- Do not keep sessions alive across a server restart (no tmux or detached ptys).
- Do not add a Dismiss or abandon action.
- Do not auto-resume `failed` sessions. Only `interrupted` ones resume at boot.
- Do not change Plane write-back on interrupt or resume.
- Do not make a queue or ticket-list UI change for interrupted rows beyond what already falls out of the data.
- Do not add a SIGTERM handler or graceful shutdown.
- Do not run paid probes, and do not test against real `claude` in CI.

## Edge Cases & Gotchas

- **The probe showed** that `claude --resume <sid>` exits 1 with `No conversation found with session ID: <sid>` in two cases: an unknown sid, and a session killed by SIGHUP before any prompt. A local slash command such as `/cost` does not create a conversation. So `prompted` must come only from `UserPromptSubmit`.
- **Lost events:** `recover()` runs before `Notifications` exists today, so any event it emits is lost. Fix the order in `server.ts`.
- **Slot counting:** `running()` counts rows `IN RUNNING` plus `starting`. A resumed row becomes `waiting_on_you` synchronously in `launch`, so the cap check inside the loop stays correct.
- **Missing worktree:** if a worktree was deleted, `node-pty` spawn may throw, or `claude` exits at once and `onExit` marks the row failed. The try/catch handles the throw. The exit becomes Failed with Resume and Start over, which is acceptable.
- **Row update on resume:** `resume` on a `failed` row clears `ended_at` via the existing UPDATE. The row's `scrollback_tail` is left as it is.
- **Fixture mode** never calls `recover`. The server skips real sessions in fixture mode, so the boot logic needs no fixture handling.
- **The `ended` status** is not in `RUNNING`, so a superseded row no longer counts toward capacity or the tabs.
- **e2e:** if the tab list filter hides non-live rows, the S11 session must still render. It does, because the page shows the row whose ref is in the URL (see `tabs` in the page).

## Navigation Anchors

- `Sessions.recover`, `Sessions.resume`, `Sessions.restart`, `Sessions.launch` in `src/server/sessions.ts`.
- `Hooks.handle` in `src/server/hooks.ts`.
- `Notifications` constructor listener in `src/server/notifications.ts`.
- The boot wiring in `server.ts`: the lines from `const sessions = new Sessions(` through `const notes = new Notifications(`.
- `SessionPage` banner in `src/app/sessions/[ref]/page.tsx`.

## Dependency Mappings

- No new external libraries.
- Internal: `Notifications` depends on the new `session.recovered` bus event, and `Sessions.resume` depends on the `prompted` column (migration index 2).

## Test Strategies

`tests/sessions.test.ts`: use the existing `setup()`, `FakePty` and the `spawned` args. Set `prompted` directly in the DB, or post a `UserPromptSubmit` through `Hooks`.

| # | Setup | Action | Expected |
|---|---|---|---|
| 1 | 2 running rows, both prompted, cap 2 | `recover()` | 2 new spawns with `--resume <sid>`, and no row left `interrupted` |
| 2 | 1 running row, not prompted | `recover()` | a fresh spawn with `--session-id`, `pty.written` holds the prefill, the old row is `ended` |
| 3 | 3 rows, cap 2 (insert the third row directly) | `recover()` | the 2 oldest resume, the third stays `interrupted` |
| 4 | 1 prompted interrupted row, 1 queued ticket, cap 2 | `recover()` | the row resumes and the queued ticket starts (await `wait`) |
| 5 | `failed` row, prompted, ticket milestone `failed` | POST resume | 200, `--resume <sid>`, status `waiting_on_you`, milestone `planning` |
| 6 | interrupted row, milestone `shipping` | POST resume | milestone `shipping` |
| 7 | `ended` row; a live row | POST resume | 409 |
| 8 | new session | `Hooks.handle` with `UserPromptSubmit` | `prompted = 1` |
| 9 | `failed` row | POST restart | a new row, prefill sent, old row `ended` |

- Update the existing "recovery" test. It calls `recover()` and then expects status `interrupted`, which now changes because recover auto-resumes. Rewrite it as case 1 or 2.
- Update the "skips the prefill on resume" test the same way: mark the row prompted first.
- `tests/milestones.test.ts`: case 10. Exactly one notification row per interrupted session after `recover()` with `Notifications` attached.
- `e2e/app.spec.ts`: case 11. `S7` and `S11` show the `Resume` and `Start over` buttons. Add `S11` to the scenario loop.
- Commands: `npm test`, `npm run lint`, `npm run e2e`, `npm run build`.

## Record Updates

- (sessions) After a server restart, sessions that were running resume automatically up to the session cap, and the queue then fills any free slots.
- (sessions) A session that ended without a PR or was interrupted by a server restart offers Resume, which continues the same Claude conversation, and Start over, which begins a new one with the brief.
- (sessions) Resuming a session that never received a prompt starts it fresh with the brief prefilled, because Claude keeps no conversation before the first prompt.

## Probes run during planning

- `claude --resume <random uuid>` (claude 2.1.325) exits 1 with `No conversation found with session ID: <uuid>`. This changed the design.
- Running `claude --session-id U`, killing it with SIGHUP after 6 s with no prompt, then `claude --resume U` exits 1 with the same error. This changed the design.
- Running `claude --session-id U`, typing the local command `/cost`, killing it, then `--resume U` gives the same error. So the flag must come from `UserPromptSubmit`.
- SIGHUP ends `claude`, so the ptys die with the server.
- Not probed: whether a resumed interactive session idles at its prompt, because that needs a paid call. It is covered by a manual check.

## Divergences (fix round)

- Fix 2 (falsify.md, unprompted row gives two notifications) was ruled as "resume first, then emit `session.recovered` and suppress by the new session id". The event bus is synchronous, so `launch()` writes "is waiting on you" before `resume()` returns. Applying that order in a probe still produced 2 rows. Instead, `recover()` still emits before resuming, and Notifications tracks the last status per ticket ref instead of per session id. The fresh restart's new id then matches the suppression (src/server/notifications.ts).
- simplify/deslop pass: ran inline (no subagents, deslop skill not invoked separately); see commit a6f185a.
- Gap analysis: Record entry 2 was amended from "ended without a PR" to "ended without a PR or was interrupted by a server restart", because interrupted rows left over at boot also offer Resume and Start over (page.tsx RELAUNCHABLE). README fixture range updated to S1..S11.
