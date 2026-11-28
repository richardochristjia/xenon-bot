# Sessions and Projects pages with empty states, plus app favicon

Tier L: the change adds one exact-path exception to the auth gate (`src/server/auth.ts`). Everything else is everyday UI work.

## Problem

- **Sessions tab goes elsewhere.** With no live session, the rail's Sessions link points to `/queue` (`src/components/Shell.tsx:26`). The click lands on Queue and Sessions never lights up. Failed or interrupted sessions waiting for Resume have no list at all.
- **Projects tab never lights up.** It links to `/settings#projects` with `on: false` (`src/components/Shell.tsx:27`). Clicked from Settings, it does nothing visible.
- **No favicon.** The browser tab shows a blank icon. The auth gate also redirects any icon request to `/login` while signed out.

## Solution

- **Sessions** gets its own page at `/sessions`. It shows the newest session per ticket: live ones first, then ended, failed and interrupted ones, newest first. Each row links to its terminal at `/sessions/<ref>`. The rail's Sessions tab always opens `/sessions`.
- **Projects** gets its own page at `/projects`. The Registered projects table and the missing-label banner move there from Settings. Settings is retitled "Settings".
- **Both pages handle three cases.** Not loaded yet shows skeleton rows. Loaded with nothing shows an empty state. A failed request with nothing loaded shows "didn't load" and Retry. The empty state never flashes before the first load.
- **Favicon** is a static `src/app/icon.svg`: the Xe avatar head, transparent background, no tile (the user picked option A). The auth gate lets the exact path `/icon.svg` through, so the login page shows the icon too.

## Acceptance Criteria

1. In S1 (no data), clicking Sessions in the rail opens `/sessions`. The link carries `aria-current="page"`, and the page shows "No sessions yet" with a link to the queue.
2. In S10, `/sessions` lists three sessions with live ones first. Clicking a row opens `/sessions/<ref>`.
3. In S7 and S11, `/sessions` shows the FRONTENDWO-13 row with status "failed" or "interrupted".
4. Clicking Projects in the rail opens `/projects`. The link carries `aria-current="page"`, and five project rows show. In S5 the missing-label banner naming Athenix_Frontend shows on `/projects`.
5. Before state loads, both pages show skeleton rows and never an empty state. When `/api/state` fails with no data loaded, both pages show "didn't load" with a Retry button.
6. `/settings` has the h1 "Settings" and no Registered projects table.
7. Signed out, `GET /icon.svg` returns 200 `image/svg+xml`, and `/settings` and `/sessions` still return 302. The login page and app pages carry `<link rel="icon" href="/icon.svg?…">`.
8. axe finds no wcag2a/wcag2aa violations on `/sessions` and `/projects`. `npm run lint`, `npm test` and `npm run e2e` pass.

### Manual

- manual: On the company server behind the HTTPS reverse proxy, open the login page signed out, then sign in and open the app. Check that the Xe icon shows in the browser tab, in both light and dark browser themes.

## Phases

1. **Rail.** In `Shell.tsx` `Rail()`, Sessions becomes `href: "/sessions", on: path.startsWith("/sessions")`. The tab lights on `/sessions` and on every `/sessions/<ref>` terminal page. Projects becomes `href: "/projects", on: path === "/projects"`. Settings keeps `on: path === "/settings"`.
2. **Sessions page.** Create `src/app/sessions/page.tsx`, the list with its loading, empty and failed states (algorithm below).
3. **Projects page.** Create `src/app/projects/page.tsx`. Move the Registered projects `<section>`, its `Health` helper and the missing-labels banner out of `src/app/settings/page.tsx`. Retitle Settings to `title="Settings"` with sub `"Local only"`. Add the loading and failed states.
4. **Favicon.** Add `src/app/icon.svg`. Add `path === "/icon.svg"` to the allowlist in `Auth.gate` (`src/server/auth.ts:94`).
5. **Tests.** Extend the gate unit test in `tests/core.test.ts`. Add e2e tests to `e2e/app.spec.ts` and update the Settings heading assertion there.

## Dialectical Outcomes (Why)

- **Sessions: list page (A), not "jump to a live session, else an empty page" (B).** B was smaller and kept the one-click jump into a terminal. It was rejected because it hides failed or interrupted sessions waiting for Resume or Start over behind an empty state. A gives the tab one stable target, so it always responds and highlights. ⌘1 to ⌘5 still jump straight to a live terminal.
- **Projects: own `/projects` route (A), not "keep on Settings and light the tab from the URL hash" (B).** Two tabs sharing one page never feels responsive. The hash approach needs extra client code, because `usePathname` omits the hash. Cost: old `/settings#projects` links land on Settings. Nothing in the app links there after this change.
- **Favicon: Xe head with no tile (A).** The user chose it over "head on a dark tile" (C, the recommendation) and an "Xe" monogram (B). Do not substitute C.
- **Projects empty state covers loading and failure only.** `src/server/config.ts:43` throws when `projects` is empty, so the server never starts with zero projects. `state.projects` is empty only before the first load (`EMPTY` in the store) or after a failed first fetch. Do not build a "no projects configured" screen.
- **The gate exception is an exact path.** A prefix match (`startsWith("/icon")`) would widen the unauthenticated surface. Next's `?hash` query is stripped by `url.parse(...).pathname` in `server.ts` before `gate` sees the path.
- **No server API change.** The state API already returns every session row, newest first, with no status filter (`src/server/api.ts:30`).

## Relevant Files (Where)

- `src/components/Shell.tsx`: rail hrefs and active states (modify).
- `src/app/sessions/page.tsx`: new Sessions list page (create). It sits beside the existing `src/app/sessions/[ref]/page.tsx`.
- `src/app/projects/page.tsx`: new Projects page (create).
- `src/app/settings/page.tsx`: remove the projects section, the banner and `Health`; retitle (modify).
- `src/app/icon.svg`: favicon (create).
- `src/server/auth.ts`: gate allowlist (modify).
- `tests/core.test.ts`: gate unit test (modify).
- `e2e/app.spec.ts`: e2e coverage (modify).
- `.agents/RECORD.md`: one entry at the end (modify).

## Key Code Context (What)

The rail today (`src/components/Shell.tsx:20-29`):

```tsx
function Rail() {
  const path = usePathname(), { state, theme, setTheme } = useXenon();
  const n = waitingCount(state);
  const items = [
    { id: "agents", label: "Agents", href: "/", on: path === "/" },
    { id: "queue", label: "Queue", href: "/queue", on: path === "/queue" },
    { id: "sessions", label: "Sessions", href: state.sessions.find((s) => ["working", "waiting_on_you", "idle"].includes(s.status)) ? `/sessions/${state.sessions.find((s) => ["working", "waiting_on_you", "idle"].includes(s.status))!.ticketRef}` : "/queue", on: path.startsWith("/sessions") },
    { id: "projects", label: "Projects", href: "/settings#projects", on: false },
    { id: "settings", label: "Settings", href: "/settings", on: path === "/settings" },
  ];
```

The auth gate (`src/server/auth.ts:93-102`):

```ts
gate(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  if (path === "/auth/login" || path.startsWith("/_next/") || path.startsWith("/internal/hooks/") || path === "/login") return true;
  if (this.session(req)) return true;
  if (path.startsWith("/api/") || path.startsWith("/auth/")) {
    res.writeHead(401, { "content-type": "application/json" }).end('{"error":"unauthorized"}');
  } else {
    res.writeHead(302, { location: "/login" }).end();
  }
  return false;
}
```

The existing gate unit test (`tests/core.test.ts:93-105`):

```ts
it("gate: 401 for api, redirect for pages, open for login and hooks (AC17)", () => {
  const { auth } = make();
  const run = (path: string) => {
    let status = 0;
    const res: any = { writeHead: (s: number) => ((status = s), { end() {} }) };
    const ok = auth.gate({ headers: {} } as any, res, path);
    return { ok, status };
  };
  expect(run("/api/state")).toEqual({ ok: false, status: 401 });
  expect(run("/")).toEqual({ ok: false, status: 302 });
  expect(run("/queue")).toEqual({ ok: false, status: 302 });
  for (const p of ["/login", "/auth/login", "/internal/hooks/abc"]) expect(run(p).ok).toBe(true);
});
```

The store (`src/lib/store.ts`):

```ts
export interface Session {
  id: string; ticketRef: string; slot: number; status: "working" | "waiting_on_you" | "idle" | "ended" | "failed" | "interrupted";
  currentTool?: string | null; lastOutputLine?: string; worktreePath?: string; startedAt?: string; endedAt?: string | null;
}
export interface Project { planeLabel: string; repoPath: string; giteaRepo: string; baseBranch: string; health?: { repoFound: boolean; labelInPlane: boolean } }
const EMPTY: XState = { tickets: [], sessions: [], projects: [], ... };
// useXenon(): { state, loaded, error, syncing, refresh, sync, post, toast, ... }
// refresh(): on success setState + setError(false) + setLoaded(true); on throw setError(true) + setLoaded(true), stale data is kept
export const AGENT_BY_SLOT = ["he", "ne", "ar", "kr", "rn"] as const;
export const ticketOf = (s: XState, ref: string) => s.tickets.find((t) => t.ref === ref);
export function ago(iso?: string | null, now = Date.now()): string
```

Shared UI to reuse (`src/components/ui.tsx`, `src/components/parts.tsx`, `src/components/Avatar.tsx`):

```ts
export const projectOf = (t: Ticket, registered: string[]) => ...
export function ProjectBadge({ label }: { label?: string })
export function ProjectDot({ label }: { label?: string })
export const projectColor = (label?: string) => ...
export function StatusChip({ s }: { s?: Pick<Session, "status" | "currentTool"> | null })
export const Kbd = ({ children }: { children: string }) => <kbd>{children}</kbd>;
export const Skeleton = ({ w = "100%", h = 12 }: { w?: string | number; h?: number }) => <span className="sk" ... aria-hidden="true" />;
export function Avatar({ agent, status = "static", size = 96 }: { agent: AgentId; status?: AvatarStatus; size?: number })
export const AGENTS: Record<AgentId, { sym: string; name: string; main: string; light: string; deep: string; eye: string }>
```

The existing empty-state pattern (`src/app/queue/page.tsx:84-90`, CSS `.empty` at `globals.css:130`):

```tsx
{loaded && !state.tickets.length && (
  <section className="empty">
    <Avatar agent="xe" status="idle" size={96} />
    <h2>{state.lastSync ? "Frontend Work is all clear" : "Your crew is ready"}</h2>
    <button type="button" className="btn" onClick={() => void sync()}>...</button>
  </section>
)}
```

The terminal page's dedupe (`src/app/sessions/[ref]/page.tsx`). Sessions arrive newest first, so the first row seen per ticket is the newest:

```ts
const LIVE = ["working", "waiting_on_you", "idle"];
const agentOf = (s: Session): AgentId => AGENT_BY_SLOT[s.slot - 1] ?? "he";
const byRef = new Map<string, Session>();
for (const s of state.sessions) if (!byRef.has(s.ticketRef)) byRef.set(s.ticketRef, s);
```

Settings page header today (`src/app/settings/page.tsx`):

```tsx
<PageHeader title="Projects & settings" sub="Local only · projects live in the config file" actions={false}>
```

The projects section to move: `<section id="projects" aria-label="Registered projects">…</section>`, including the `missingLabels` banner inside it, plus the `Health` helper at the top of the file. Settings still uses `state.projects[0]?.baseBranch` in its Sessions card. Keep that line.

Favicon SVG, option A. Write it exactly as below:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M12 25.5h8l-4 4.5z" fill="#BFDBFE"/><rect x="4.5" y="14" width="4" height="7" rx="2" fill="#2F78E0"/><rect x="23.5" y="14" width="4" height="7" rx="2" fill="#2F78E0"/><rect x="8" y="3" width="16" height="23" rx="8" fill="#2F78E0"/><rect x="8" y="3" width="14" height="21" rx="7" fill="#60A5FA"/><rect x="9.5" y="8.5" width="13" height="8" rx="4" fill="#0F1B33"/><rect x="11.5" y="11.5" width="3.4" height="1.8" rx=".9" fill="#BFDBFE"/><rect x="17.1" y="11.5" width="3.4" height="1.8" rx=".9" fill="#BFDBFE"/><rect x="10.5" y="5" width="4" height="1.6" rx=".8" fill="#BFDBFE" transform="rotate(-18 12.5 5.8)"/></svg>
```

## Implementation Algorithm (How)

### Sessions page (`src/app/sessions/page.tsx`, `"use client"`)

1. `const { state, loaded, error, refresh } = useXenon()`.
2. Dedupe: walk `state.sessions` in order and keep the first row per `ticketRef`.
3. Sort: rows whose status is in `LIVE` come first, then the rest. Within each group keep the incoming order (newest first). Use a stable sort on `LIVE.includes(status) ? 0 : 1`.
4. Render `<PageHeader title="Sessions" sub={`${live} running · ${ended} ended`} />`, then `<main className="page">`.
5. Branch:
   - `!loaded`: three `<Skeleton>` rows.
   - `loaded && error && rows.length === 0`: `<section className="empty">` with h2 "Sessions didn't load" and `<button className="btn" onClick={() => void refresh()}>Retry</button>`.
   - `loaded && rows.length === 0`: `<section className="empty">` with `<Avatar agent="xe" status="idle" size={96} />`, h2 "No sessions yet", the muted line "Approve a ticket's prompt and an agent starts work here.", and `<Link href="/queue">Open queue →</Link>`.
   - Otherwise, a list. Each row is a `<Link href={`/sessions/${s.ticketRef}`}>` containing:
     - the slot agent's `Avatar` (size 32), from `agentOf(s)`;
     - the agent name;
     - the mono ticket ref, and the ticket title from `ticketOf`;
     - `ProjectBadge` with `projectOf(ticket, state.projects.map(p => p.planeLabel))`;
     - `StatusChip s={s}`;
     - muted ``ago(s.endedAt ?? s.startedAt)``.
6. Keep markup accessible. The list is a `<ul>` of `<li>`, each holding one link. Avatars already carry `role="img"` and an aria-label.
7. Styling: reuse existing classes (`page`, `empty`, `needlist`/`needrow`, `muted`, `mono`, `ellipsis`) where they fit. Add only minimal CSS to `globals.css` if a row needs it.

### Projects page (`src/app/projects/page.tsx`, `"use client"`)

1. `const { state, loaded, error, refresh } = useXenon()`, plus `check = state.connections.planeCheck`.
2. `<PageHeader title="Projects" sub="One Plane label → one repo · edit in the config file" />`.
3. Branch:
   - `!loaded`: skeleton rows.
   - `loaded && !state.projects.length`: `<section className="empty">` with h2 "Projects didn't load", the muted line "The state request failed.", and Retry calling `refresh()`. After a load, empty projects can only mean failure.
   - Otherwise, the moved table, unchanged, and below it the missing-labels banner, unchanged.
4. Drop `id="projects"` from the section, since the anchor is gone.

### Settings page

Remove the projects section, the banner and `Health`. Remove imports the file no longer uses (likely `ProjectDot` and `projectColor`). `tsconfig.json` has no `noUnused*` flag, so `npm run lint` won't flag them: check by eye. Change the header to `title="Settings" sub="Local only"`.

### Auth gate

Add `|| path === "/icon.svg"` to the first allowlist condition. Nothing else changes.

## Anti-Goals (Out of Scope)

- Editing or removing projects from the UI. Projects stay in the config file, and the disabled Edit/Remove buttons stay as they are.
- Session filters, search, pagination or grouping beyond live-then-ended.
- A redirect from `/settings#projects` to `/projects`.
- `favicon.ico`, Apple touch icons and a web manifest.
- Server API changes. Do not add a sessions endpoint, because `/api/state` already carries everything.
- Changing the Agents or Queue pages, or the `StateBanner` "Couldn't reach Plane" copy.

## Edge Cases & Gotchas

- **The empty state must not flash.** `state` starts as `EMPTY`, so gate every empty branch on `loaded`.
- **A failed first load means `error && loaded` with empty arrays.** A failed later refresh keeps stale data, so the pages keep showing it. Only the zero-rows case shows "didn't load".
- **The route `/sessions` sits beside `/sessions/[ref]`.** Both are client pages; Next resolves the static segment first. The rail's `path.startsWith("/sessions")` lights the tab on both.
- **A ticket restarted after a failure has two session rows.** Dedupe so only the newest shows.
- **A session's ticket may be missing from `state.tickets`** (for example, closed in Plane). Then render the ref only, with no title and no badge. Never crash.
- **Keep the gate exception an exact match.** `/icon.svg.map`, `/icon.svgx` and `/icon` must stay gated.
- **Next emits the icon link as `/icon.svg?icon.<hash>.svg`** in both dev and production builds (probed). The query does not reach `gate`.
- **The e2e test "Settings screen" asserts the heading "Projects & settings".** Update it to "Settings".
- **Fixture scenario state is global to the server.** e2e tests run serially and set scenarios explicitly, so each new test sets its own scenario.
- **Failure test.** `refresh` sets `error` only when it throws: it calls `r.json()` with no `r.ok` check (`src/lib/store.ts:65-71`). Fulfill with an empty body, `page.route("**/api/state", r => r.fulfill({ status: 500, body: "" }))`, before `page.goto`, so `r.json()` throws and the catch path runs. Do not change `refresh`.

## Navigation Anchors

- `Rail()` in `src/components/Shell.tsx`
- `PageHeader` in `src/components/Shell.tsx` (shared header + `StateBanner`)
- `useXenon` / `XenonProvider` / `refresh` in `src/lib/store.ts`
- `Auth.gate` in `src/server/auth.ts`
- `fixtureState` in `src/server/fixture.ts` (scenarios S1 to S11)
- `src/app/sessions/[ref]/page.tsx` (dedupe pattern, `agentOf`)

## Dependency Mappings

- No new external dependencies.
- Internal: the new pages import `PageHeader` (Shell), `Avatar`/`AGENTS` (Avatar), `ProjectBadge`/`ProjectDot`/`projectColor`/`projectOf`/`StatusChip` (ui), `Skeleton` (parts), and `useXenon`/`ago`/`ticketOf`/`AGENT_BY_SLOT`/`Session` (store).

## Test Strategies

- **Unit (`tests/core.test.ts`, gate test).** Assert that `run("/icon.svg").ok` is true. Assert that `run("/icon.svg.map")`, `run("/settings")` and `run("/sessions")` return `{ ok: false, status: 302 }`. Run with `npm test`.
- **e2e (`e2e/app.spec.ts`).** Run with `npm run e2e`; Playwright starts `XENON_FIXTURE=1 npm run dev` on port 4600, or reuses one already running.
  - S1: from `/`, click the rail link "Sessions". Expect the URL `/sessions`, the link to have `aria-current="page"`, the heading "No sessions yet" and a link "Open queue". Run axe.
  - S10: on `/sessions`, expect three session links, with the first row a live status. Clicking FRONTENDWO-17 goes to `/sessions/FRONTENDWO-17`.
  - S7, then S11: the FRONTENDWO-13 row shows "failed", then "interrupted".
  - S1: click the rail link "Projects". Expect the URL `/projects`, `aria-current="page"`, 5 table body rows. Run axe.
  - S5: `/projects` shows the alert containing "Athenix_Frontend".
  - Route `/api/state` to 500. Both `/sessions` and `/projects` show the "didn't load" heading and a Retry button, and no "No sessions yet".
  - Signed out (fresh context, no login): `request.get("/icon.svg")` returns 200 with content-type `image/svg+xml`. `page.goto("/login")` gives a `link[rel="icon"]` whose href starts with `/icon.svg`.
  - Update "Settings screen" to expect the heading "Settings", and expect no "Registered projects" region.
- **Lint.** Run `npm run lint`.

## Record Updates

- (auth) Signed-out requests reach only the login page, the login endpoint, Next.js static assets, the app icon and the Claude Code hook endpoint.
