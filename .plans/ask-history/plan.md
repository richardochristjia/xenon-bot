# Ask chat: history, thinking UI, scrolling, dropdown chevron

Tier L (declared): adds a database table, two server endpoints, moves the chat thread owner check from memory to the database, and amends a Record entry.

Branch `ask-history`, stacked on `codebase-chat` (PR #17, still open). The pull request targets `codebase-chat`; the owner retargets it to `main` after #17 merges.

**Base for every step: `origin/codebase-chat`, never `main`.** Tier measurement, the context pack, every review and blast-radius diff (`git diff origin/codebase-chat...HEAD`), and the pull request (`gh pr create --base codebase-chat`) all use it. Diffing against `main` would re-review the 12 commits already in PR #17. If a step re-runs `tier.mjs`, pass `--base origin/codebase-chat`.

Design source of truth: the handoff canvas, board **15 · Ask: thinking, steps, scrolling and history** (https://claude.ai/artifact/9fJaxK2B9DwHb75gyymhq1, artboard `Ask-More`, component `Ask-Panel` states `thinking`, `answer`, `steps`, `steps-open`, `jump`, `history`, `history-empty`, `cant-continue`). Copy and measurements in this spec are taken from it; this spec wins where they differ.

## Problem

The codebase chat (floating panel, `src/components/AskWidget.tsx`) has four rough edges:

1. **Scrolling.** The thread always jumps to the bottom on every streamed chunk (`AskWidget.tsx:83`), so you can't scroll up to read while an answer streams. The scrollbar is the browser default, and scrolling inside the panel chains to the page behind it.
2. **Dropdown chevron.** Every `select` uses the browser's own arrow, which sits nearly against the right edge (`globals.css:124`, `padding: 0 8px`).
3. **No way back to a past thread.** A thread lives only in the browser tab. The server remembers who owns a thread in an in-memory map (`src/server/ask.ts:128`), so a reload loses the thread and a server restart makes it unresumable (410 `thread_expired`).
4. **Thinking UI.** While waiting, the panel shows a grey "Thinking…" line that changes to "Reading X.tsx" (`AskWidget.tsx:213`). Once the answer arrives there is no record of what the agent looked at.

The working tree also carries an **uncommitted fix** (from stash, on this branch now) that stops long step text and long citations from scrolling the chat sideways: `stepLabel` in `src/lib/ask-place.ts`, `.ask-status` ellipsis and `.ask-cite` wrapping in `globals.css`, a long Grep pattern and long citation in `fixtureAsk`, a `stepLabel` unit test, and an e2e no-sideways-scroll check. Commit it first, as its own commit.

## Solution

- **Scrolling:** thin scrollbar in the app's colours, `overscroll-behavior: contain`, auto-scroll only while the reader is within 48px of the bottom, otherwise a "Jump to latest" pill above the composer.
- **Chevron:** every `select` gets `appearance: none`, the app's own 12px chevron 10px from the right, 28px right padding, per theme.
- **History (server, SQLite):** a new `ask_threads` table stores each thread (owner, project, title = first question, turns with steps, the Claude session to resume, a `gone` flag). Two GET endpoints list and open **your own** threads only. A route-level wrapper checks ownership from the database and saves each turn when it ends (done, error, or stopped). Kept 30 days, at most 50 per person, no delete.
- **History (client):** a clock button in the panel header swaps the panel to a History view (Back, "History", New thread, Minimize; no composer), grouped Today / This week / Older. Clicking a row reopens it to read and keep asking.
- **Can't continue:** when Claude's saved conversation is gone (resume fails with `No conversation found with session ID`), the thread is marked gone, still opens to read, and shows "This conversation can't be continued. Start a new thread to keep asking." with asking off.
- **Thinking:** before the first answer text, a card with the 26px agent (blinking), three bouncing dots and the current step on one line with an ellipsis. While text streams, small dots trail the answer. After it finishes, a collapsed pill above the answer sums up the steps ("Looked at 4 files · searched 2 times"); opening it lists each step. Steps are saved with the thread.

## Phases

1. **Commit the sideways-scroll fix.** Run lint and `npx vitest run tests/ask.test.ts tests/core.test.ts`; commit the 6 source/test files as `fix(ask): keep long step text and citations from scrolling sideways` (leave `.plans/codebase-chat/run-state.md` for the plan-checkpoint commit or include it in a `docs(plan)` commit).
2. **Thread store and server.** Migration, `src/server/ask-threads.ts`, Ask changes (resume by session, thread-gone detection, drop the in-memory owner map), the route wrapper, the two GET endpoints, fixture changes, unit tests.
3. **Widget: scrolling, chevron, thinking card, steps pill.** CSS and `AskWidget.tsx`, pure helpers in `src/lib/ask-place.ts` with unit tests.
4. **Widget: History view and can't-continue.** History view, reopen, gone state, e2e tests.

Verification and Record Updates follow.

## Dialectical Outcomes (Why)

- **Server SQLite over localStorage (user chose 1A).** Works across devices, survives reloads and restarts. Rejected localStorage: per-browser only, and threads could be read but not continued after a restart.
- **Live card plus a steps log (user chose 2B).** Shows what the answer is based on; the server already streams every tool step. Rejected the card alone: no record afterwards.
- **Mock first (user chose 3A).** Board 15 was signed off before this spec.
- **Server writes the turns; the client never POSTs history.** No new write endpoint, so viewer permissions stay unchanged (viewers' only action is still `POST /api/ask`) and a client can't forge another person's thread or plant fake answers. The saved answer is the already-masked text the stream carried.
- **Persistence lives in a route-level wrapper, not inside `Ask`.** One wrapper covers both the real agent and the fixture generator, so e2e exercises saving and reopening. `Ask` stays an agent runner: it takes `resume?: string` instead of a thread id and owns no thread state.
- **Stable thread id plus a separate `session` column.** The thread id the client holds is the first Claude session id. Whether a resumed SDK query reports the same or a new session id was not probed; storing the latest session id separately and resuming from it works either way.
- **404 for someone else's thread, not 403.** Doesn't confirm that a thread id exists. Nobody, the owner included, can see another person's threads.
- **No delete button (decided).** Rows drop off after 30 days or beyond 50 per person.
- **History button disabled while an answer is running.** Avoids aborting or orphaning a live stream when switching threads. Smallest correct behaviour.
- **The chevron applies to every select (decided).** All dropdowns match. `.search` keeps its current padding and no chevron.

## Relevant Files (Where)

- `src/server/db.ts`: append one migration (the `ask_threads` table).
- `src/server/ask-threads.ts` (new): store functions and the `askThread` wrapper.
- `src/server/ask.ts`: `Ask.ask` takes `resume?: string`; remove the `threads` map, the 410/403 owner checks and `thread_expired`; detect a missing conversation and yield a `thread_gone` error.
- `server.ts`: wire the wrapper into `POST /api/ask`; add `GET /api/ask/threads` and `GET /api/ask/threads/:id`. Both go before the `if (fixture && path.startsWith("/api/"))` branch, next to the POST route.
- `src/server/fixture.ts`: `fixtureAsk(resume)` gives each new thread a unique id and echoes a resumed one.
- `src/lib/ask-place.ts`: pure helpers `stepSummary`, `stepLine`, `historyGroup`, `historyTime`, `nearBottom`.
- `src/components/AskWidget.tsx`: thinking card, trailing dots, steps pill, scroll follow and Jump pill, History view, gone state.
- `src/app/globals.css`: select chevron per theme, `.ask-body` scroll styling, new `.ask-*` classes and keyframes.
- `tests/ask.test.ts`: update the `Ask` tests, add store/wrapper/helper tests.
- `tests/core.test.ts`: migration test only if this file already asserts the migration count or `user_version`. Check, and update to match.
- `e2e/app.spec.ts`: thinking/steps, jump pill, history and reopen tests.
- `.agents/RECORD.md`: Record Updates at the end.

## Key Code Context (What)

Current `Ask` thread state and resume (`src/server/ask.ts`):

```ts
export type AskEvent =
  | { type: "thread"; id: string } | { type: "text"; text: string } | { type: "tool"; name: string; path: string }
  | { type: "blocked" } | { type: "done" } | { type: "error"; code: string; message: string };

export class Ask {
  private running = new Map<string, number>();
  private byProject = new Map<string, number>();
  private threads = new Map<string, string>();
  constructor(private cfg: Config, private env: Env, private queryFn: QueryFn = sdkQuery as unknown as QueryFn,
    private ensure: (cfg: Config, p: Project, idle?: boolean) => Promise<string> = askWorktree) {}

  async *ask(a: { user: string; project: unknown; question: unknown; threadId?: unknown; signal?: AbortSignal }): AsyncGenerator<AskEvent> {
    // ... project + question validation (400) ...
    const tid = typeof a.threadId === "string" && a.threadId ? a.threadId : undefined;
    if (tid) {
      const owner = this.threads.get(tid);
      if (!owner) throw new AskError(410, "thread_expired", "This thread ended when Xenon restarted.");
      if (owner !== a.user) throw new AskError(403, "not_your_thread", "Not your thread");
    }
    // ... caps (429), then yield* this.run(a.user, p, q, tid, idle, a.signal)
  }
  // in run():
  //   ...(tid ? { resume: tid } : {}),
  //   if (m.session_id && !sid) { sid = m.session_id as string; this.threads.set(sid, user); yield { type: "thread", id: sid }; }
  //   } else if (m.type === "result" && m.subtype !== "success" && !limited) {
  //     throw new Error(`ask agent failed: ${m.subtype}`);
  //   }
  //   catch: if (ac.signal.aborted) return; usage_limit → error usage_limit; else error "failed"
}
```

`askRoute` primes the generator so an `AskError` thrown before the first yield becomes a JSON error response; it audits, then streams NDJSON, and calls `gen.return()` in `finally`:

```ts
export async function askRoute(gen: AsyncGenerator<AskEvent>, db: DB, actor: string, project: unknown, req, res, ac) {
  req.on("close", () => ac.abort());
  let first: IteratorResult<AskEvent>;
  try { first = await gen.next(); } catch (e) {
    if (!(e instanceof AskError)) throw e;
    return void res.writeHead(e.status, { "content-type": "application/json" }).end(JSON.stringify({ error: e.code, message: e.message }));
  }
  try { audit(db, actor, "ask", String(project)); /* writeHead 200 ndjson, stream */ }
  finally { await gen.return(undefined); }
}
```

Route today (`server.ts:92`):

```ts
if (path === "/api/ask" && req.method === "POST" && me) {
  const b = await readJson(req), ac = new AbortController();
  const gen = fixture ? fixtureAsk(b.threadId) : ask.ask({ user: me.userId, project: b.project, question: b.question, threadId: b.threadId, signal: ac.signal });
  return await askRoute(gen, db, `${me.displayName} (${me.userId})`, b.project, req, res, ac);
}
```

Viewer rule (`src/server/auth.ts:25`): every GET is allowed for viewers, plus `POST /api/ask`. The new endpoints are GET, so no change.

```ts
return ["GET", "HEAD", "OPTIONS"].includes(method) || path === "/auth/logout" || (method === "POST" && path === "/api/ask") ? null : 403;
```

Migrations (`src/server/db.ts`): `const MIGRATIONS = [ ...sql strings ]`; `openDb` runs each pending entry in a transaction and bumps `PRAGMA user_version`. Append, never edit an old entry.

Fixture (`src/server/fixture.ts:202`), after the uncommitted fix:

```ts
export async function* fixtureAsk(threadId: unknown): AsyncGenerator<import("./ask.ts").AskEvent> {
  yield { type: "thread", id: "fx-1" };
  if (threadId === "fx-1") yield { type: "text", text: "Following up: the form posts to /auth/login (src/pages/Login/LoginForm.tsx:72).\n" };
  else { /* text, Read tool, text, long Grep tool, long citation text */ }
  yield { type: "done" };
}
```

Widget state today (`AskWidget.tsx`):

```ts
interface Turn { q: string; a: string; blocked: number; stopped?: boolean }
type Notice = { kind: "busy" | "limit" | "expired" | "fail"; text: string };
useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns, notice]);   // line 83, always yanks
// tool event: setStatus(stepLabel(ev.name ?? "", ev.path ?? ""))
// 410 → drop({ kind: "expired", text: "This thread ended when Xenon restarted." })
<div role="status" className="ask-status">{busy && (status || (turns[turns.length - 1]?.a ? "" : "Thinking…"))}</div>
```

Existing helpers to reuse: `AskAgent({ size, blink })` (the blink class is `ask-blink`), `Ico({ d, size })`, `I` icon paths, `stepLabel(tool, path)` in `src/lib/ask-place.ts`, the thin-scrollbar pattern in `src/app/home.css:230` (`scrollbar-width: thin; scrollbar-color: var(--border-control) transparent; overscroll-behavior: contain`). Theme tokens live in `globals.css` under `:root, :root[data-theme="dark"]` and `:root[data-theme="light"]`.

## Implementation Algorithm (How)

### Phase 2: store and server

**Migration** (append to `MIGRATIONS`):

```sql
CREATE TABLE ask_threads (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL, title TEXT NOT NULL,
  session TEXT NOT NULL, turns TEXT NOT NULL DEFAULT '[]', gone INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX ask_threads_owner ON ask_threads(owner, updated_at);
```

`owner` is the Plane user id (`me.userId`). Timestamps are ISO strings (`new Date().toISOString()`), so string order is time order.

**`src/server/ask-threads.ts`:**

```ts
export interface Step { name: string; path: string }
export interface SavedTurn { q: string; a: string; blocked: number; steps: Step[]; stopped?: boolean }
export const KEEP_DAYS = 30, KEEP_PER_USER = 50;
```

- `listThreads(db, owner, now = Date.now())` returns `{ id, project, title, updatedAt }[]`, newest first. It filters `updated_at >= cutoff` (cutoff = now − 30 days) and applies `LIMIT 50`. It never returns turns.
- `getThread(db, owner, id, now)` returns `{ id, project, title, turns: SavedTurn[], gone: boolean, updatedAt }`, or `null` when the row is missing, belongs to another owner, or is older than 30 days.
- `saveTurn(db, { id, owner, project, session, turn, now })`:
  - Runs in one transaction.
  - A new id inserts a row with `title = turn.q.slice(0, 200)`, `turns = [turn]` and both timestamps.
  - An existing id (same owner) appends the turn, sets `session` and `updated_at`.
  - Then prune: delete every row with `updated_at < cutoff`, and every row of this owner beyond the newest 50.
- `markGone(db, id)` sets `gone = 1`.
- `askThread(db, owner, threadId: unknown, question: unknown, run: (resume?: string, project?: string) => AsyncGenerator<AskEvent>, requestedProject: unknown): AsyncGenerator<AskEvent>`:
  1. Set `tid` to a non-empty string `threadId`, else undefined.
  2. If `tid` is set:
     - Look up `row = getThread(db, owner, tid)`.
     - If there is no row, throw `AskError(404, "thread_not_found", "This thread is no longer available. Start a new thread.")`.
     - If `row.gone`, throw `AskError(410, "thread_gone", "This conversation can't be continued. Start a new thread to keep asking.")`.
  3. Set `project = row?.project ?? requestedProject`. Call `run(row?.session, project)` and iterate it.
  4. While iterating, keep `id = tid` and `session = row?.session`, and collect `a = ""`, `steps = []`, `blocked = 0`, `seen = false`, `ended = false` and `gone = false`. Handle each event:
     - `thread`: set `seen = true`, `session = ev.id` and `id ??= ev.id`, then yield `{ type: "thread", id }`. The id the client holds stays stable.
     - `text`: `a += ev.text`, then yield the event.
     - `tool`: push `{ name, path }` onto `steps`, then yield.
     - `blocked`: `blocked++`, then yield.
     - `done`: `ended = true`, then yield.
     - `error`: `ended = true`. If `ev.code === "thread_gone"`, set `gone = true` and replace the event with `{ type: "error", code: "thread_gone", message: <the 410 text above> }`. Then yield.
  5. In `finally` (this runs on normal end, on error, and when `askRoute` calls `gen.return()` after a client abort):
     - If `gone` and `tid` is set, call `markGone(db, tid)` and save nothing.
     - Otherwise, only if `seen` (a `thread` event came from `run` in **this** request), call `saveTurn`. Don't test `id`/`session`: on a follow-up both come from the row before any event, so a 429, 400 or early stop would append an empty turn.
       Call `saveTurn` with `{ q: question trimmed, a, blocked, steps, stopped: !ended || undefined }`.
     - Wrap the save in try/catch and `console.error` on failure. A failed save must never break the stream or skip `run`'s own `finally`, which frees the cap slot.
  - Errors thrown by `run` before its first yield (`AskError` 400/429) propagate unchanged, so `askRoute` turns them into JSON. Nothing is saved, because no `thread` event arrived.

**`src/server/ask.ts`:**

- `ask(a: { user; project; question; resume?: string; signal? })`: delete the `threads` map, the `tid` owner block, `thread_expired` and `not_your_thread`. Pass `resume` to `run`, which sets `...(resume ? { resume } : {})`.
- Change `run`'s first-session-id line to `if (m.session_id && !sid) { sid = m.session_id as string; yield { type: "thread", id: sid }; }`.
- Detect a missing conversation. Add a module-level `const GONE = /No conversation found/i`.
  - On a non-success `result` message (and not `limited`): if `GONE.test(JSON.stringify(m))`, throw `new ThreadGoneError()` (a small local class). Otherwise keep the existing generic throw.
  - In `catch`, before the usage-limit check: if `e instanceof ThreadGoneError || GONE.test(String((e as Error)?.message ?? e))`, yield `{ type: "error", code: "thread_gone", message: "This conversation can't be continued." }`.
  - Probe evidence: resuming a missing session gives `result/error_during_execution`, then the iterator throws with `No conversation found with session ID: …`. Both paths are covered.

**`server.ts`:**

```ts
if (path === "/api/ask" && req.method === "POST" && me) {
  const b = await readJson(req), ac = new AbortController();
  const gen = askThread(db, me.userId, b.threadId, b.question,
    (resume, project) => fixture ? fixtureAsk(resume) : ask.ask({ user: me.userId, project, question: b.question, resume, signal: ac.signal }), b.project);
  return await askRoute(gen, db, `${me.displayName} (${me.userId})`, b.project, req, res, ac);
}
if (path === "/api/ask/threads" && req.method === "GET" && me) return json(res, 200, { threads: listThreads(db, me.userId) });
const th = path.match(/^\/api\/ask\/threads\/([\w-]{1,100})$/);
if (th && req.method === "GET" && me) { const t = getThread(db, me.userId, th[1]); return t ? json(res, 200, t) : json(res, 404, { error: "not_found" }); }
```

**`src/server/fixture.ts`:** keep a module counter. `fixtureAsk(resume)` yields `{ type: "thread", id: resume ?? \`fx-${++n}\` }`. A follow-up (`resume` set) yields the follow-up text. Otherwise it yields the existing first answer (text, Read, text, long Grep, long citation). Then it yields `done`. Update the existing e2e follow-up expectation if it depended on `"fx-1"`.

### Phase 3: widget polish

**Helpers (`src/lib/ask-place.ts`), all pure:**

- `stepSummary(steps: { name: string }[]): string`. `Read` counts as files; `Grep` and `Glob` count as searches.
  - Both: `"Looked at 4 files · searched 2 times"`.
  - Singular forms: `"Looked at 1 file"` and `"searched 1 time"`.
  - Only searches: `"Searched 3 times"`.
  - No steps: `""`.
- `stepLine(step): { verb: string; what: string }`. Read gives `{ verb: "Read", what: path }`, Grep gives `{ verb: "Searched for", what: path }`, and Glob gives `{ verb: "Looked for", what: path }`.
- `nearBottom(el: { scrollHeight; scrollTop; clientHeight }, px = 48)` returns `el.scrollHeight - el.scrollTop - el.clientHeight <= px`.

**Turn state:** `interface Turn { q; a; blocked; steps: { name: string; path: string }[]; stopped?: boolean }`. A new turn starts with `steps: []`. The `tool` event appends to the last turn's steps and also sets the status label (`stepLabel`, already there).

**Thinking card:** show it when `busy` and the last turn's `a` is empty. Render it inside the last turn, after `.ask-q`:

```
<div className="ask-think" role="status">
  <span className="ask-think-face"><AskAgent size={26} blink /></span>
  <span className="ask-think-text">
    <span className="ask-dots" aria-hidden="true"><i/><i/><i/></span>
    <span className="ask-think-step">{status || "Thinking…"}</span>
  </span>
</div>
```

- The agent sits in a 30px circle with a 1.5px `#60A5FA` ring on `var(--inset)`.
- The card itself: `var(--surface2)` background, 1px border, radius `12px 12px 12px 4px`, padding `8px 14px 8px 8px`, `align-self: flex-start`, `max-width: 100%`, `min-width: 0`.
- The step: 12px, `var(--text2)`, single line with an ellipsis.
- Remove the old `.ask-status` line and its CSS. The card replaces it, and the `sr` "Answer ready" status stays.

**Trailing dots:** while `busy` and the last turn has text, render `<span className="ask-dots trail" aria-hidden="true"><i/><i/><i/></span>` inline at the end of that turn's `.ask-a`. Use 4px dots.

**Dots animation (CSS):**

```css
@keyframes askDots { 0%,60%,100% { transform: translateY(0); opacity: .45 } 30% { transform: translateY(-3px); opacity: 1 } }
.ask-dots i { animation: askDots 1.1s ease-in-out infinite }
.ask-dots i:nth-child(2) { animation-delay: .15s }
.ask-dots i:nth-child(3) { animation-delay: .3s }
```

The dots are 6px, colour `var(--link)` (or the run-text token), and the animation is turned off under `prefers-reduced-motion: reduce`. Use the reduced-motion block the `ask-blink` rule already uses.

**Steps pill:**
- Show it for a turn that is not the running turn and has `steps.length > 0`. Place it above `.ask-a`, after `.ask-q` and the blocked line.
- `<button type="button" className="ask-steps" aria-expanded={open}>`, containing a list icon, the `stepSummary(t.steps)` text, and a 12px chevron that rotates 90° when open.
- The pill: 26px high, radius 13, `var(--inset)` background, 1px border, `var(--muted)` text at 12px.
- Opening it shows `<ol className="ask-steplist">`. Each item has a 14px icon (search for Grep/Glob, file for Read), `verb` in muted text, and `what` in mono 11.5px with `overflow-wrap: anywhere`.
- The open state is per turn index in a `Set<number>` state, not saved, and reset by `reset()` and when a thread is loaded.

**Scrolling:**
- `.ask-body` adds `overflow-x: hidden; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--border-control) transparent;`.
- Make the body's wrapper `position: relative` so the Jump pill can sit absolutely at the bottom centre of the body, above the composer.
- Add `follow = useRef(true)` and `const [jump, setJump] = useState(false)`. In the body's `onScroll`, set `follow.current = nearBottom(el)` and call `setJump(false)` when it is true.
- Replace the effect at line 83: on `[turns, notice]`, if `follow.current` scroll to the bottom, else `setJump(true)`.
- `send()` sets `follow.current = true` before adding the turn, so asking always shows your question.
- Loading a thread from History also scrolls to the bottom.
- The Jump pill is `<button className="ask-jump">` with a down-arrow icon and the text "Jump to latest". Clicking scrolls to the bottom (`behavior: "smooth"`, or `"auto"` under reduced motion), sets `follow.current = true` and hides the pill.

**Chevron (`globals.css`):**
- Split the shared rule so `.search` keeps `padding: 0 8px` and no chevron.
- Add a token per theme: `--select-chevron: url("data:image/svg+xml,…")`. It is a 12px `M6 9l6 6 6-6` stroke path, `stroke-width='2'`, in `--muted`'s colour for that theme, URL-encoded (`#` becomes `%23`). Dark uses `#9CA6B3` and light uses `#5F636B`.
- `select { appearance: none; -webkit-appearance: none; padding: 0 28px 0 8px; background: var(--inset) var(--select-chevron) no-repeat right 10px center / 12px 12px; }`. Keep the existing height, border, radius, colour and font.
- Check the ask header select (`.ask-head select`, max-width 120/220, and the 44px mobile height) still fits.

### Phase 4: History view

**Helpers (`src/lib/ask-place.ts`):**
- `historyGroup(updatedAt: string, now: Date): "Today" | "This week" | "Older"`. "Today" means the same local calendar day. "This week" means within the last 7 days and not today. Everything else is "Older".
- `historyTime(updatedAt: string, now: Date): string`:
  - Today: `"just now"` under 1 minute, `"N min ago"` under 60 minutes, else `"N h ago"`.
  - This week: short weekday, e.g. `"Mon"`.
  - Older: `"Nov 14"`. Use `toLocaleDateString("en-US", { month: "short", day: "numeric" })` and `{ weekday: "short" }`.

**State:**
- `const [view, setView] = useState<"chat" | "history">("chat")`.
- `history: { id; project; title; updatedAt }[] | null` (null while loading), plus a `historyError` string.

**Header:**
- In the chat view, insert a History icon button before New thread. Its label is "History" and its path is `M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2`. It is disabled while `busy`, with the title "History (available when the answer finishes)".
- In the history view, the header shows:
  - a Back button, labelled "Back to chat" with path `M15 6l-6 6 6 6`;
  - `<h2>History</h2>`;
  - a spacer;
  - a text button "New thread" with the plus icon, which calls `reset()` and `setView("chat")`;
  - Minimize.
- There is no project select and no full-screen button in History. The Full screen state is kept.

**Opening History:**
- `setView("history")`, `setHistory(null)`, then `fetch("/api/ask/threads")`.
- On success, show the threads. On failure, show `historyError = "Couldn't load your threads. Try again."` with a Retry button.

**History body:**
- While loading, show a muted "Loading…" line.
- With rows, group them in order Today / This week / Older and skip empty groups.
  - Each group label is uppercase 11px, `var(--faint)`.
  - Each row is a `<button className="ask-hrow">`. The title uses `-webkit-line-clamp: 2`. The meta line is `{project} · {historyTime}`.
  - The row whose id equals the current `threadId` gets the class `current` and `aria-current="true"`, drawn with a 1px `#60A5FA` (`var(--link)`) outline.
  - The footer note reads "Only you can see your threads. They're kept for 30 days."
- With no rows, show the clock icon, then "No past threads yet", then "Your questions show up here, so you can pick one up again later. Threads are kept for 30 days.", then an amber "Ask a question" button that calls `setView("chat")` and focuses the composer.
- The composer is hidden in the history view.

**Reopening a row:**
1. `fetch(\`/api/ask/threads/${id}\`)`.
2. On 200:
   - `abort.current?.abort()`, then `setTurns(t.turns.map(...))`, keeping `steps` and `stopped`.
   - Set `setThreadId(t.id)`, `setProject(t.project)` and `setNotice(t.gone ? GONE_NOTICE : null)`.
   - Clear the open-steps set, set `follow.current = true` and `setView("chat")`.
3. On 404, show the `historyError` "This thread is no longer available." and refresh the list.
- If `t.project` is no longer a configured project, still show the thread. The select falls back to the first project, so keep `proj` as-is in that case.

**Gone state:**
- Rename the notice kind `expired` to `gone`: `GONE_NOTICE = { kind: "gone", text: "This conversation can't be continued. Start a new thread to keep asking." }`, rendered with the `info` style.
- When `gone`:
  - Disable the textarea and Send, and hide the example buttons.
  - The notice shows the "New thread" button, the existing amber small button.
- POST responses:
  - 410 → `drop(GONE_NOTICE)`. For 410 keep the turns and **don't** put the question back in the box, because asking is off.
  - 404 `thread_not_found` → drop with a `fail` notice using the server message.
  - A stream `error` event with `code === "thread_gone"` → remove the pending turn and set `GONE_NOTICE`.
  - Delete the old "This thread ended when Xenon restarted." copy.

**`reset()`:** also clears the open-steps set and `jump`, sets `follow.current = true`, and sets `view` to `"chat"`.

## Anti-Goals (Out of Scope)

- No delete or rename of threads, no search in History, no sharing threads with others, and no owner view of viewers' threads.
- No cap on turns per thread or on answer size beyond what is already there.
- No change to the agent's tools, the path guard, masking, the sparse worktree, caps (1 per user, 2 total) or the audit (it still never stores question text).
- No change to Claude's own transcript retention on disk.
- No migration of in-flight in-memory threads. Threads started before deploy are not in History.
- No new client write endpoint for history.
- The draft agent's outside-repo read gap is a separate follow-up ticket. Don't touch `src/server/draft.ts`.
- No `.harness/` fixture creation.

## Edge Cases & Gotchas

- **Audit stores the actor and project, never the question; `ask_threads` stores the question and the masked answer.** This is the intended change, and the Record Updates say so. Never log question text to the console.
- **`gen.return()` path:** when the client stops, `askRoute`'s `finally` calls `gen.return()` on the wrapper. Its `finally` must save the stopped turn, then let the inner `for await` close `run`, which frees the cap slot. Keep `saveTurn` synchronous (`node:sqlite` is sync), so nothing awaits between them.
- **A thread event arrives before a resume failure.** The SDK may emit a session id (init) and then fail with "No conversation found". The wrapper must not save a turn in that case. The `gone` flag wins.
- **A thread id from the client is untrusted:** cap its length and characters in the GET route regex (`[\w-]{1,100}`). For POST, `getThread` with an arbitrary string is a parameterised query, which is safe. Use prepared statements everywhere.
- **The 30-day cutoff is applied on read and on save,** so expired rows vanish even if nobody asks again.
- **The owner is `me.userId` (Plane user id), not `displayName`.**
- **Fixture ids:** `fx-N` must be unique per server process, because the e2e tests share one fixture server and one in-memory DB. A test asserting history must not assume an empty list. Scope assertions to the thread it created, for example by its title text.
- **Turn JSON:** `turns` is a JSON array column. Parse with try/catch and fall back to `[]`.
- **Auto-scroll:** the `onScroll` handler fires for programmatic scrolls too. A programmatic scroll to the bottom leaves `nearBottom` true, so that's fine.
- **Chevron:** Firefox needs `appearance: none` (not just the `-webkit-` prefix). Check that the select's text doesn't run under the chevron at `max-width: 120px`.
- **Reduced motion:** dots, the blink and smooth scrolling are all off under `prefers-reduced-motion: reduce`.
- **Stage named paths only.** The checkout has unrelated untracked files (`.lavish/`, `.plans/end-done-session/*`, `.plans/home-page-update/taste/`). Never run `git add -A` or `git add .`.
- **Running e2e:** the real Xenon holds port 4600 in the main checkout, so Playwright can't start its own server there. Run e2e in a scratch copy:
  - Clone the checkout with `cp -cR`. Turbopack refuses a symlinked `node_modules`, so don't symlink it.
  - Change the port to 4611 in that copy's `xenon.config.example.json` and `playwright.config.ts`.
  - Run `npx playwright test`, then delete the copy. The disk is nearly full.

## Navigation Anchors

- `askRoute` and `Ask.ask` / `Ask.run` in `src/server/ask.ts`.
- `POST /api/ask` in `server.ts` (around line 92).
- `MIGRATIONS` in `src/server/db.ts`.
- `fixtureAsk` in `src/server/fixture.ts`.
- `AskWidget` in `src/components/AskWidget.tsx`: `send()`, `handle()`, `reset()`, the header JSX, `.ask-body` JSX, the effect at line 83.
- The `.ask-*` block and the `select` rule in `src/app/globals.css`.

## Dependency Mappings

- No new external libraries. Use `node:sqlite` (already used by `db.ts`), React, and the existing SDK.
- `src/server/ask-threads.ts` imports `DB` from `./db.ts`, and `AskError` and `AskEvent` from `./ask.ts`.
- `server.ts` imports `askThread`, `listThreads` and `getThread`.
- `AskWidget.tsx` imports the new helpers from `@/lib/ask-place`.

## Acceptance Criteria

Automated:

1. The sideways-scroll fix is committed on its own, and its tests pass.
2. A new `ask_threads` migration applies on a fresh DB and on a DB at the previous version.
3. After an answer finishes, the thread is saved with the owner, project, title (the first question), the masked answer, its steps and the session. A follow-up appends a turn to the same thread id.
4. A stopped answer is saved with `stopped: true`. An answer that fails before any thread event saves nothing.
5. `GET /api/ask/threads` lists only the caller's threads, newest first, at most 50, none older than 30 days, without turns.
6. `GET /api/ask/threads/:id` returns the caller's thread with turns. It returns 404 for another user's thread, an unknown id or one older than 30 days.
7. `POST /api/ask` with another user's or an unknown `threadId` returns 404 and saves nothing. With a thread marked gone, it returns 410 `thread_gone`.
8. A resume that fails with "No conversation found" streams an `error` with code `thread_gone` and marks the thread gone, without saving a turn.
9. Saving prunes rows older than 30 days, and this user's rows beyond the newest 50.
10. A viewer can list and open their own threads, and still can't call any non-ask write route.
11. `Ask` no longer keeps an in-memory thread map. Resume uses the saved session.
12. While waiting, the thinking card shows the agent, dots and the current step on one line. A long step never makes the chat scroll sideways.
13. After the answer, a collapsed pill reads "Looked at N files · searched M times". Opening it lists each step, and the list doesn't scroll sideways.
14. If you scroll up while an answer streams, the view stays put and "Jump to latest" appears. Clicking it scrolls to the bottom and hides it. At the bottom, the view follows the stream.
15. `.ask-body` has a thin scrollbar and `overscroll-behavior: contain`.
16. Every `select` has `appearance: none`, the custom chevron and 28px right padding. `.search` is unchanged.
17. History groups threads into Today / This week / Older, shows the title (2 lines max) and project · time, and outlines the open thread. The empty state shows "No past threads yet".
18. Reopening a thread from History shows its turns and steps, and asking a follow-up continues it.
19. A thread marked gone opens to read, shows "This conversation can't be continued. Start a new thread to keep asking.", and has asking off. New thread works from there.
20. The History button is disabled while an answer is running.
21. Lint, typecheck, `npx vitest run` and the e2e suite all pass.

Manual (need the real agent, account or device):

- manual: resume a real thread after restarting Xenon. Ask a question, restart the server, open History, reopen the thread and ask a follow-up. It continues with context.
- manual: the can't-continue state with a real missing session. Delete the session's transcript file under `~/.claude/projects/<cwd-slug>/`, reopen the thread from History, and ask. You see the can't-continue notice, and the thread shows as gone afterwards.
- manual: sign in as a viewer and as the owner in two browsers. Each sees only their own threads in History.
- manual: on a phone (<600px), the History view and the thinking card fit the full-height sheet with no sideways scroll.
- manual: the chevron in light theme and dark theme, in Chrome, Safari and Firefox.

## Test Strategies

| # | Test | File | Check |
|---|---|---|---|
| 1 | Migration on fresh and previous-version DB | tests/ask.test.ts (or core.test.ts if it owns migrations) | `openDb(":memory:")` has `ask_threads`, and `user_version` equals `MIGRATIONS.length` |
| 2 | saveTurn insert, then append; title from the first q; session updated | tests/ask.test.ts `describe("ask threads")` | rows and turns JSON |
| 3 | list: own only, newest first, no turns, 30-day filter | same | two owners, old row |
| 4 | get: own → thread; other/unknown/old → null | same | |
| 5 | prune beyond 50 per owner and older than 30 days | same | insert 52, check 50 left, oldest gone |
| 6 | askThread: saves done turn with steps and masked text; follow-up appends | same | fake `run` generator |
| 7 | askThread: stopped via `gen.return()` saves `stopped: true`; run frees slot (finally ran) | same | |
| 8 | askThread: 404 unknown/other owner thread; 410 gone thread; nothing saved | same | |
| 9 | askThread: `thread_gone` error marks gone, saves no turn | same | |
| 9b | askThread: a follow-up whose `run` throws 429 (or 400) before any event leaves `turns.length` unchanged | same | |
| 10 | Ask: resume option comes from `resume` arg; no owner checks remain | tests/ask.test.ts `describe("Ask")` (update "checks input and thread owners" to input only) | `calls[1].options.resume` |
| 11 | Ask: result error with "No conversation found" and a thrown "No conversation found" both yield `thread_gone` | same | |
| 12 | Helpers: `stepSummary` (both, singular, searches only, empty), `stepLine`, `nearBottom`, `historyGroup`, `historyTime` (fixed `now`) | tests/ask.test.ts | |
| 13 | viewerBlock allows GET /api/ask/threads and /api/ask/threads/x | tests/core.test.ts (where viewerBlock is tested) | |
| 14 | e2e: thinking card and steps pill (collapsed, opens, lists the long Grep pattern, no sideways scroll) | e2e/app.spec.ts | |
| 15 | e2e: Jump to latest appears after scrolling up while streaming, hides on click | e2e/app.spec.ts (make the fixture stream slow enough or long enough, e.g. a small delay between events) | |
| 16 | e2e: ask, open History, see the thread under Today with the project, reopen it, follow-up appends | e2e/app.spec.ts | |
| 17 | e2e: select computed style has `appearance: none` and `padding-right: 28px` | e2e/app.spec.ts | |
| 18 | e2e: existing floating-chat, drag and no-sideways-scroll tests still pass | e2e/app.spec.ts | |

Commands: `npm run lint`, `npx tsc --noEmit` (if the repo has a typecheck script, use it), `npx vitest run`. For e2e, run `npx playwright test` in a scratch copy on port 4611 (see Gotchas).

## Record Updates

Amend this entry:

- (chat) The server resumes a chat thread only for the user who started it, and only until the server restarts.

to:

- (chat) The server resumes a chat thread only for the user who started it.

Add these entries:

- (chat) Chat threads persist to the `ask_threads` table with their questions, masked answers and the steps the agent took.
- (chat) Each user can list and reopen only their own chat threads.
- (chat) Chat threads are bounded by 30 days and 50 per user, and no one can delete them.
- (chat) A chat thread whose Claude conversation is gone stays readable but can't be continued.

## Review divergence (unattended)
- Interrogate reviewers were given 12 tool calls instead of 8 and allowed to run proof tests in a scratch copy under the scratchpad, because the run requires a proof per finding. The checkout was not touched. No repo-own review skill or agent exists.

## Fix divergence (unattended)
- `threadProject` treats a non-string or empty thread id as "no thread" (the same normalisation `askThread` already applies to `tid`), so a new question never binds `undefined` into SQLite.
- `askThread` keeps using its own `row` for the project instead of calling `threadProject` again (equivalent, saves a query).
- The session-leak check in the HTTP test looks at keys, not the raw text, because the fixture answer contains words like `useAuthSession`.

## Simplify and deslop round
- reopen() now calls reset(t.project) instead of repeating its state clears; .ask-hist shares the .ask-body scroll rule; toTop renamed toLatest. Behaviour unchanged.
- Skipped: threadProject plus the project argument of askThread overlap (one extra getThread read per follow-up); kept so the audit row and the agent share one project. `as any` row casts match the codebase style.
- Deslop found nothing else; e2e not re-run this round (only a CSS selector merge and a reset reuse).
