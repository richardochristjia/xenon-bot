- AC5 skeleton-before-load: now asserted by an e2e that delays /api/state (closed).
- Review (interrogate): `refresh` had no `r.ok` check, so a JSON 5xx showed "No sessions yet" on /sessions. Reproduced by falsify; fixed in dfd30de with an e2e (closed).

- Blast radius: docs/design/HANDOFF.md:45,53,465 still say Projects lives at /settings#projects (docs only). Gate exact-path /icon.svg proven over real http (200 vs 302 for .map, /settings, /projects, /sessions).

- Falsify: after the `r.ok` fix, any non-ok /api/state on other pages also sets `error` (keeps stale data, same as network failure). Checked: only sessions and projects read `error`.
