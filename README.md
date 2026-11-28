# xenon-bot

Dashboard that turns Plane tickets into Claude Code sessions and Gitea pull requests. One owner, two gates:
approve the drafted prompt (Gate 1), approve forge's plan (Gate 2).

Needs: Node 22+, `git`, `curl`, the `claude` CLI, the `plane` CLI (plane-cli, `f953eb9` or newer).

## Run on a laptop

```sh
npm ci
cp xenon.config.example.json xenon.config.json   # edit owner, projects, repo paths
cp .env.example .env                             # fill the secrets
npx playwright install chromium                  # Lavish thumbnails
npm run doctor                                   # every line should say OK
npm run dev                                      # http://localhost:4600
```

Try it without Plane, Gitea or Claude: `XENON_FIXTURE=1 npm run dev`, log in with token `fixture`
(`/api/fixture/state?id=S1..S11` switches the scenario). Never set `XENON_FIXTURE` on the server.

Login takes the owner's Plane API token; it is verified against Plane and never stored.

## Server setup

1. Create a `xenon` user; clone this repo to `/opt/xenon-bot`; clone each project repo and `git fetch origin development` in it.
2. `npm ci && npx playwright install chromium`. `npm run build` may be needed if you serve a production build.
3. Log in to Plane for that user: `plane` profile at the path in `plane.profile`.
4. `xenon.config.json`: set `host` (keep `127.0.0.1` behind the proxy), `publicUrl`, `owner.planeUserId`, `lavish.publicUrl`, projects.
   A non-loopback `host` without `owner.planeUserId` makes the server exit.
5. `.env`: `GITEA_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`), `XENON_COOKIE_SECRET` (16+ random chars).
   Do not set `ANTHROPIC_API_KEY`; sessions must bill the Claude plan.
6. Reverse proxy: adapt `deploy/nginx.example.conf` (HTTPS, WebSocket upgrade, `lavish.<domain>`).
7. Service: adapt `deploy/xenon.service`, then `systemctl enable --now xenon`.
8. `npm run doctor` as the `xenon` user: all OK, exit code 0.

## Config reference (`xenon.config.json`)

| Key | Meaning |
| --- | --- |
| `host`, `port`, `publicUrl` | Bind address, port, and the URL users open (https on the server) |
| `owner.planeUserId` | Plane user id allowed to log in |
| `allowedPlaneUserIds` | Members allowed in Frontend Work; any other member blocks drafting |
| `plane.host`, `workspace`, `project`, `profile` | Plane location and the `plane` CLI profile file |
| `gitea.host`, `gitea.owner` | Gitea base URL and organisation |
| `lavish.localUrl`, `lavish.publicUrl` | Lavish on this machine, and its public address |
| `worktreeRoot` | Where per-ticket git worktrees live |
| `maxConcurrent` | Session cap, 1 to 5 (default 2); extra approvals queue |
| `autoSync` | `{enabled, minutes}`; syncs only, never drafts |
| `projects[]` | `planeLabel`, `repoPath`, `giteaRepo`, `baseBranch`, `stack`, `color` |

## `.env` reference

| Variable | Meaning |
| --- | --- |
| `GITEA_TOKEN` | Reads repos, finds PRs, retargets them |
| `CLAUDE_CODE_OAUTH_TOKEN` | Owner's Claude subscription token (optional on a logged-in laptop) |
| `XENON_COOKIE_SECRET` | Signs session cookies, 16+ chars |
| `XENON_CONFIG` | Config path, default `./xenon.config.json` |
| `XENON_FIXTURE` | `1` serves fake data; never on the server |

## Commands

`npm run lint` (tsc), `npm test` (vitest), `npm run e2e` (Playwright, fixture mode), `npm run doctor`.
