# Walkthrough fixture

Runs the real app in its own fixture mode (`XENON_FIXTURE=1`): Plane, Gitea and Claude are answered from canned scenarios in `src/server/fixture.ts` (see `fake/README.md`). No real backend, token or config file is read.

| Command | What it does |
|---|---|
| `node .harness/start.mjs` | Starts the app on `http://localhost:4612` (override `XENON_HARNESS_PORT`) with `XENON_NEXT_DIR=.next-harness`. Prints the URL. |
| `node .harness/stop.mjs` | Stops what `start` started, removes its temp folder. |
| `node .harness/selftest.mjs` | start, load `/login`, log in, open `/sessions`, assert no request left localhost (external ones such as Google Fonts are aborted and counted), stop. Exit 0 = works. |
| `node .harness/screenshot.mjs <name> [path]` | PNG to `.harness/out/<name>.png`. |
| `node .harness/video.mjs <name> <script.mjs>` | Records the script's actions to `.harness/out/<name>.webm`. |

Log in with token `fixture` (owner), `fixture-viewer` (viewer) or `fixture-outsider` (refused). `GET /api/fixture/state?id=S1..S11` switches scenario.

## Faked

Everything the app talks to: Plane (tickets, members), Gitea (PR state), Claude (ask, sessions). The in-memory database is thrown away on exit.

## Not faked

Terminal sessions (pty, WebSocket) and real git worktrees: the fixture shows their screens, not live processes. The driver aborts HTTP requests to non-localhost hosts but does not intercept WebSockets. Treat those as `manual:` criteria.

## Environment rules

- **Local data:** the app's own repo checkout; fixture mode uses `:memory:` and writes only under `data/` (gitignored) and the build folder `.next-harness/` (gitignored by `.next-*/`).
- **taste-test may write:** the temp folder (`$TMPDIR/xenon-harness-*`), `.harness/out/`, `.harness/.state.json`, `.next-harness/`.
- **Leave alone:** the owner's dev server on 127.0.0.1:4600 (`.next/`), any server on 4611 (Playwright e2e) and the `.next-test`, `.next-e2e` folders. Never set up Plane, Gitea or Claude credentials.
