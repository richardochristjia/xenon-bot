The fake backend is the app's own fixture mode (`src/server/fixture.ts`, switched on by `XENON_FIXTURE=1`).
It answers for Plane, Gitea and Claude with canned scenarios S1..S11 and keeps its data in memory.
Logins: token `fixture` (owner), `fixture-viewer` (viewer), `fixture-outsider` (refused). No real token is read or needed.
Switch scenario with `GET /api/fixture/state?id=S1`.
