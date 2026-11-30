## Build
- [x] Remap dark tokens and hard-coded dark hex in src/app/globals.css (single pass, map in plan.md)
- [x] Remap dark home vars in src/app/home.css (lines 2-7 only change)
- [x] Remap xterm background in src/components/Terminal.tsx
- [x] Remap TILE and zz colour in src/components/Avatar.tsx
- [x] Remap project chip fills and NEUTRAL in src/components/ui.tsx

## Verification
- [x] Grep for map keys in the 5 files returns 0 hits (except #3A4350, also a new value)
- [x] git diff shows light-theme blocks in globals.css and home.css unchanged
- [x] npm run lint passes
- [~] npm test: 123 passed, 4 skipped; only tests/ac-server.test.ts suite fails ("server exited 1", also on baseline) - not fully green
- [ ] npm run e2e passes, axe color-contrast included

## Manual checks
- [ ] manual: real server, dark mode — Agents, Queue, a ticket, a session: cards distinct from the page, borders visible
