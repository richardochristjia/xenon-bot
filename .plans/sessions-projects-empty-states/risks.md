- AC5 skeleton-before-load is covered by code (every empty branch gated on `loaded`) but no e2e asserts the skeleton frame. Check: throttle /api/state in a browser and watch /sessions and /projects.
- Review (interrogate): `refresh` in src/lib/store.tsx has no `r.ok` check, so a JSON 5xx from /api/state shows "No sessions yet" on /sessions. Unproven in a browser; see review.md Consider 1. e2e not run in real repo by reviewers.

- Blast radius: docs/design/HANDOFF.md:45,53,465 still say Projects lives at /settings#projects (docs only). Gate exact-path /icon.svg proven over real http (200 vs 302 for .map, /settings, /projects, /sessions).

- Falsify: after the `r.ok` fix, any non-ok /api/state on other pages also sets `error` (keeps stale data, same as network failure). Checked: only sessions and projects read `error`.
