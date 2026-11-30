- tests/ac-server.test.ts fails on this machine (dev server holds .next/dev lock), same on baseline; re-run with the dev server stopped before shipping.
- Masking `key|token|secret|password` + 8 chars also hides ordinary prose like "token: handling" (src/server/ask.ts maskSecrets). Check: ask how token handling works and read the answer for over-masking.
- `Ask` assumes SDK messages carry `session_id` on stream/assistant messages and that resume keeps the same id (src/server/ask.ts run). Check: real two-turn chat; the follow-up must not 410.
- A hook denial is counted in `pathGuard` and emitted as `blocked` after the next SDK message, so it can lag one message (ask.ts). Check: manual secret-path ask shows the blocked note.
- Fixture e2e must verify the NDJSON stream is not buffered by Next/proxy in production (server.ts route is before Next, but check behind the real reverse proxy). Check: curl -N the real server through its proxy.
- e2e could not run on port 4600 here (a dev server already held it and the .next/dev lock); ran a copy of the repo on port 4611 instead, 38 of 38 passed. Check: stop the dev server, run `npm run e2e` in the repo.
- One run of the existing "Shortcuts: ?, S, n, cmd+1 and escape" e2e failed once (cmd+1 did not navigate) and passed on the next two runs (e2e/app.spec.ts:391). Looks like a cold-compile race, not the widget. Check: re-run e2e a few times.
- Touch drag (pointer events with `touch-action: none`) is untested by the mouse-based e2e (src/components/AskWidget.tsx launcher). Check: the manual phone drag item.
- Launcher drag is mouse-tested at 1280px only; on a narrow window the left snap (left 88px) may overlap page content under the sheet breakpoint. Check: drag at 700px wide.
- AC13 e2e and tests/ac-server.test.ts ran only in a repo copy (port 4611), not in the repo, because a dev server holds port 4600 and .next/dev. Check: stop the dev server, run npm test and npm run e2e in the repo. The Manual checks in tasks.md are manual and stay unticked.

## Review risks
- SECRET_GLOBS is a deny list and will lag. Consider an allowlist. Brace and symlink glob bypasses are unconfirmed against the real SDK.
- A slot leak (askRoute throw) can lock out all users until restart. Fixed in b102b65 (gen.return in finally).
- Fix step: the new sparse rules `!id_*`, `!*service-account*` and `!*adminsdk*` also hide ordinary source files with those names (e.g. `id_utils.ts`), so the chat cannot cite them. Accepted by falsify; narrow the glob if a project hits it.
- Spec check: ac-server (6/6) and e2e (38/38) re-ran in a repo copy on port 4611 after the review fixes; `npm test` in this checkout fails only ac-server (dev server holds .next/dev). Record entries match plan.md. SECRET_GLOBS deliberately leaves out application-*.properties, appsettings.*.json and .yarnrc.yml (falsify.md).
