# Context pack

BASE: main (merge base a9168ef)
CHANGED: 4 source/record files (+plan folder), +~120/-10 excluding plan files

## What this change does
Owner-only End session: `POST /api/sessions/:sid/end` kills a live session whose ticket has a PR; the existing `onExit` marks the row `ended` and starts the next queued ticket. `resume` now also accepts `ended` rows; any relaunch is refused when the ticket already has a running session.

## Files
- `src/server/sessions.ts` — session lifecycle; new `end()` (:183), `relaunchable(sid, statuses)` (:174) with busy-ref guard, `/end` route in `handle` (:216)
- `src/app/sessions/[ref]/page.tsx` — Sessions page; End session button in ticket bar (:81), "Ended" banner with Resume (:92)
- `tests/sessions.test.ts` — new `describe("end session")` tests 1-8; old "recovery and resume 7" lost its ended-row 409 assertion
- `.agents/RECORD.md` — 3 added (sessions) entries (:76-78)

## API contracts
- `POST /api/sessions/{sid}/end` -> 200 `{ok:true}`; 404 unknown sid; 409 `{error:"not endable"}` unless live handle in `this.live`, status in working/waiting_on_you/idle and `tickets.pr` set (`src/server/sessions.ts:183`)
- `POST /api/sessions/{sid}/resume` -> now also valid for `ended`; 409 `not resumable` if ref busy or cap full (`sessions.ts:174`)
- `POST /api/sessions/{sid}/restart` -> still failed/interrupted only (`sessions.ts:196`)
- Viewers blocked by `viewerBlock` in `src/server/auth.ts` (returns 403; tested, no new auth code)

## Test entry points
- `tests/sessions.test.ts` — `npx vitest run tests/sessions.test.ts`; full: `npm test` (`vitest run`)
- Known pre-existing failure: `tests/ac-server.test.ts` ("server exited 1") fails with and without the change

## Acceptance criteria
1. Owner ends a live session whose ticket has a PR: pty killed, row becomes `ended` with `ended_at`, `session.end` audited with actor `owner`, slot freed and next queued ticket starts. Check: tests 1, 4.
2. End is refused with 409 when the ticket has no PR or the session is not live; 404 for unknown sid. Check: tests 2, 3.
3. A viewer's POST to `/api/sessions/:sid/end` is blocked by `viewerBlock`. Check: test 8.
4. Resume on an `ended` row relaunches with `--resume <sid>` and keeps the ticket milestone. Check: test 5.
5. Resume on an `ended` row returns 409 while the ticket already has a running session. Check: test 6.
6. Start over (`/restart`) on an `ended` row returns 409. Check: test 7.
7. The End button renders only for the owner, on a live session whose ticket has a PR; the ended banner offers Resume and no Start over. Check: code review of `page.tsx` plus typecheck/build.
8. manual: with a real `claude` session and an open PR: click End session, confirm; terminal shows "Session ended." and tab leaves the strip. Click Resume; Claude reopens with earlier conversation (needs real claude, outside automated verification).

## Do not re-derive
- `end()` does not touch the row; `onExit` (`sessions.ts:132`) sets `ended` (not `failed`, since a PR exists), saves scrollback, emits `session.ended`, calls `startNext()`.
- Resume keeps milestone via existing `CASE` at `sessions.ts:120`; restart resets to `planning`, hence restart stays blocked for `ended`.
- Resume of an `ended` row with `prompted=0` falls to `restart` -> 409 (accepted in plan).
- The busy-ref guard in `relaunchable` also applies to restart/recover callers; previously no same-ref check existed.
- Never auto-ends; no `kill()` caller existed before. Out of scope: bulk end, worktree deletion, auto-end on merge, archived tickets.
- Ended banner shows only while the URL names the ticket (`page.tsx:27`); UI has no rendered test.

## Diff
Diff excludes plan-folder files.

```diff
diff --git a/.agents/RECORD.md b/.agents/RECORD.md
index 47e8a7d..bb19381 100644
--- a/.agents/RECORD.md
+++ b/.agents/RECORD.md
@@ -73,6 +73,9 @@ Entries are added or amended **only with human approval**.
 - (sessions) After a server restart, sessions that were running resume automatically up to the session cap, and the queue then fills any free slots.
 - (sessions) A session that ended without a PR or was interrupted by a server restart offers Resume, which continues the same Claude conversation, and Start over, which begins a new one with the brief.
 - (sessions) Resuming a session that never received a prompt starts it fresh with the brief prefilled, because Claude keeps no conversation before the first prompt.
+- (sessions) Xenon never stops a session on its own, and a session ends only when Claude exits or the owner ends it.
+- (sessions) The owner can end a live session from the Sessions page once its ticket has a pull request, which stops Claude and frees its slot.
+- (sessions) A session the owner ended offers Resume, which continues the same Claude conversation in the same worktree.
 - (auth) Signed-out requests reach only the login page, the login endpoint, Next.js static assets, the app icon and the Claude Code hook endpoint.
 - (home) On desktop viewports that fit the side-by-side layout, Agents Home locks page scroll and only the active ticket tab body scrolls.
 - (home) The Agents Home ticket panel defaults to Plane tickets and remembers its active tab for the browser session.
diff --git a/src/app/sessions/[ref]/page.tsx b/src/app/sessions/[ref]/page.tsx
index ef3013d..d494630 100644
--- a/src/app/sessions/[ref]/page.tsx
+++ b/src/app/sessions/[ref]/page.tsx
@@ -78,6 +78,7 @@ export default function SessionPage() {
             <Avatar agent={agentOf(cur)} size={30} /><b>{AGENTS[agentOf(cur)].name}</b>
             <Link href={`/tickets/${t.ref}`} className="mono">{t.ref}</Link><ProjectBadge label={project} /><span className="ellipsis">{t.title}</span>
             <span style={{ flex: 1 }} /><MilestoneLabel t={t} /><StatusChip s={cur} />
+            {!viewer && LIVE.includes(cur.status) && t.pr && <button type="button" className="btn" onClick={() => { if (window.confirm("End this session? Claude stops; you can resume it later.")) void post(`/api/sessions/${cur.id}/end`); }}>End session</button>}
             <span className="muted">started {ago(cur.startedAt)} ago</span>
           </div>
           {RELAUNCHABLE.includes(status ?? "") && (
@@ -88,6 +89,12 @@ export default function SessionPage() {
               <button type="button" className="btn" onClick={() => setHist(!hist)}>Open terminal history</button>
             </div>
           )}
+          {status === "ended" && (
+            <div className="banner" role="status">
+              <b>Ended{t.pr ? ` · PR #${t.pr.number}` : ""}</b><span style={{ flex: 1 }} />
+              {!viewer && <button type="button" className="btn strong" onClick={() => void post(`/api/sessions/${cur.id}/resume`)}>Resume</button>}
+            </div>
+          )}
         </>
       )}
       <main className="sessgrid">
diff --git a/src/server/sessions.ts b/src/server/sessions.ts
index 9ac6706..507b63d 100644
--- a/src/server/sessions.ts
+++ b/src/server/sessions.ts
@@ -170,17 +170,30 @@ export class Sessions {
     void this.startNext();
   }
 
-  /** Failed or interrupted row that may be relaunched, with the guard shared by resume and restart. */
-  private relaunchable(sid: string): { s?: any; err?: Res } {
+  /** Row in one of `statuses` that may be relaunched, with the guard shared by resume and restart. */
+  private relaunchable(sid: string, statuses: string[]): { s?: any; err?: Res } {
     const s = this.db.prepare("SELECT ref, worktree, status, prompted FROM sessions WHERE id = ?").get(sid) as any;
     if (!s) return { err: { status: 404, body: { error: "not_found" } } };
-    if (!["failed", "interrupted"].includes(s.status) || this.running() >= this.cfg.maxConcurrent) return { err: { status: 409, body: { error: "not resumable" } } };
+    const busy = this.db.prepare(`SELECT 1 FROM sessions WHERE ref = ? AND status IN ${RUNNING}`).get(s.ref);
+    if (!statuses.includes(s.status) || busy || this.running() >= this.cfg.maxConcurrent) return { err: { status: 409, body: { error: "not resumable" } } };
     return { s };
   }
 
+  /** Owner stops a live session whose ticket has a PR; onExit then marks the row ended and starts the next queued ticket. */
+  end(sid: string): Res {
+    const s = this.db.prepare("SELECT ref, status FROM sessions WHERE id = ?").get(sid) as any;
+    if (!s) return { status: 404, body: { error: "not_found" } };
+    const t = this.db.prepare("SELECT pr FROM tickets WHERE ref = ?").get(s.ref) as any;
+    const h = this.live.get(sid);
+    if (!h || !t?.pr || !["working", "waiting_on_you", "idle"].includes(s.status)) return { status: 409, body: { error: "not endable" } };
+    audit(this.db, "owner", "session.end", sid);
+    h.kill();
+    return { status: 200, body: { ok: true } };
+  }
+
   /** Start over: a new conversation with the brief prefilled; the old row ends. */
   restart(sid: string): Res {
-    const { s, err } = this.relaunchable(sid);
+    const { s, err } = this.relaunchable(sid, ["failed", "interrupted"]);
     if (err) return err;
     const sessionId = this.launch(s.ref, s.worktree);
     // only after a successful launch, so a failed one leaves the old row resumable
@@ -190,17 +203,17 @@ export class Sessions {
 
   /** Continue the same conversation; a row Claude never got a prompt for has none, so it starts fresh. */
   resume(sid: string): Res {
-    const { s, err } = this.relaunchable(sid);
+    const { s, err } = this.relaunchable(sid, ["failed", "interrupted", "ended"]);
     if (err) return err;
     return s.prompted ? { status: 200, body: { sessionId: this.launch(s.ref, s.worktree, sid) } } : this.restart(sid);
   }
 
   async handle(method: string, path: string): Promise<Res | null> {
-    const m = path.match(/^\/api\/sessions\/([^/]+)\/(restart|resume)$/);
+    const m = path.match(/^\/api\/sessions\/([^/]+)\/(restart|resume|end)$/);
     if (!m) return null;
     if (method !== "POST") return { status: 405, body: { error: "method_not_allowed" } };
     const [, sid, action] = m;
-    return action === "restart" ? this.restart(sid) : this.resume(sid);
+    return action === "restart" ? this.restart(sid) : action === "end" ? this.end(sid) : this.resume(sid);
   }
 
   /** `/ws/terminal/:id` after the caller authenticated: replay scrollback, then raw data both ways. */
diff --git a/tests/sessions.test.ts b/tests/sessions.test.ts
index 6d8dae2..22c7cb9 100644
--- a/tests/sessions.test.ts
+++ b/tests/sessions.test.ts
@@ -14,6 +14,7 @@ import { Notifications } from "../src/server/notifications.ts";
 import { HostRunner, sanitizeBrief } from "../src/server/runner.ts";
 import { Sessions } from "../src/server/sessions.ts";
 import { listAudit } from "../src/server/audit.ts";
+import { viewerBlock } from "../src/server/auth.ts";
 
 const sh = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
 const tmp = () => mkdtempSync(join(tmpdir(), "xenon-s-"));
@@ -341,11 +342,9 @@ describe("recovery and resume", () => {
     expect((await post(s, sid))?.status).toBe(200);
     expect(s.row("SELECT milestone m FROM tickets").m).toBe("shipping");
   });
-  it("7: live, ended and no-slot rows give 409", async () => {
+  it("7: live and no-slot rows give 409", async () => {
     const s = setup(1), [sid] = await running(s, 1);
     expect((await post(s, sid))?.status).toBe(409); // live
-    s.db.prepare("UPDATE sessions SET status='ended'").run();
-    expect((await post(s, sid))?.status).toBe(409);
     s.db.prepare("UPDATE sessions SET status='failed'").run();
     s.ticket("FRONTENDWO-2");
     await s.sessions.approve("FRONTENDWO-2"); // takes the only slot
@@ -369,3 +368,68 @@ describe("recovery and resume", () => {
     expect(s.row("SELECT COUNT(*) n FROM sessions").n).toBe(2);
   });
 });
+
+describe("end session", () => {
+  const live = async (s: ReturnType<typeof setup>, pr = true, n = 1) => {
+    for (let i = 1; i <= n; i++) { s.ticket(`FRONTENDWO-${i}`); await s.sessions.approve(`FRONTENDWO-${i}`); }
+    if (pr) s.db.prepare("UPDATE tickets SET pr=?, milestone='pr_open' WHERE ref='FRONTENDWO-1'").run('{"number":7}');
+    return s.row("SELECT id FROM sessions WHERE ref='FRONTENDWO-1'").id as string;
+  };
+  const post = (s: ReturnType<typeof setup>, sid: string, a: string) => s.sessions.handle("POST", `/api/sessions/${sid}/${a}`);
+
+  it("1: ends a live session with a PR, audited as owner", async () => {
+    const s = setup(), sid = await live(s);
+    expect((await post(s, sid, "end"))?.status).toBe(200);
+    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
+    expect(s.ptys[0].killed).toBe(true);
+    expect(s.row("SELECT status, ended_at FROM sessions").ended_at).toBeTruthy();
+    expect(listAudit(s.db).some((a: any) => a.action === "session.end" && a.actor === "owner")).toBe(true);
+  });
+  it("2: refuses without a PR", async () => {
+    const s = setup(), sid = await live(s, false);
+    expect((await post(s, sid, "end"))?.status).toBe(409);
+    expect(s.ptys[0].killed).toBe(false);
+    expect(s.row("SELECT status FROM sessions").status).toBe("waiting_on_you");
+  });
+  it("3: refuses an ended row, 404 for unknown sid", async () => {
+    const s = setup(), sid = await live(s);
+    await post(s, sid, "end");
+    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
+    expect((await post(s, sid, "end"))?.status).toBe(409);
+    expect((await post(s, "nope", "end"))?.status).toBe(404);
+  });
+  it("4: frees the slot so a queued ticket starts", async () => {
+    const s = setup(1), sid = await live(s);
+    s.ticket("FRONTENDWO-2");
+    expect((await s.sessions.approve("FRONTENDWO-2")).body).toEqual({ queuePosition: 1 });
+    await post(s, sid, "end");
+    await wait(() => s.spawned.length === 2);
+    expect(s.spawned[1].args).toContain("FRONTENDWO-2");
+  });
+  it("5: resumes an ended row with --resume, milestone unchanged", async () => {
+    const s = setup(), sid = await live(s);
+    s.db.prepare("UPDATE sessions SET prompted=1").run();
+    await post(s, sid, "end");
+    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
+    expect((await post(s, sid, "resume"))?.status).toBe(200);
+    expect(s.spawned[1].args.slice(0, 2)).toEqual(["--resume", sid]);
+    expect(s.row("SELECT milestone m FROM tickets").m).toBe("pr_open");
+  });
+  it("6: resume is refused while the ticket has a running session", async () => {
+    const s = setup(), sid = await live(s);
+    s.db.prepare("UPDATE sessions SET prompted=1").run();
+    await post(s, sid, "end");
+    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
+    s.db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES ('r2','FRONTENDWO-1',2,'working','k','/x','z')").run();
+    expect((await post(s, sid, "resume"))?.status).toBe(409);
+  });
+  it("7: Start over is refused on an ended row", async () => {
+    const s = setup(), sid = await live(s);
+    await post(s, sid, "end");
+    await wait(() => s.row("SELECT status FROM sessions").status === "ended");
+    expect((await post(s, sid, "restart"))?.status).toBe(409);
+  });
+  it("8: viewers cannot POST /end", () => {
+    expect(viewerBlock("POST", "/api/sessions/x/end")).toBe(403);
+  });
+});
```
