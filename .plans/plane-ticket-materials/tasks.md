## Plane wrapper
- [x] Let `run()` in `src/server/plane.ts` take an optional project override
- [x] Add `view(ref)`, `downloadAsset(ref, assetId, dir)` and `page(pageId, project?)`

## Fetch step
- [x] Add an optional Plane dependency (a narrow interface) to the `Draft` constructor
- [x] Rebuild `<wt>/.xenon/` with a `.gitignore` containing `*` on every draft
- [x] Download attachments into `.xenon/attachments/` with the 10-file / 20 MB cap and sanitised names
- [x] Collect page ids from `page_links` plus description URLs (same workspace only, deduped, cap 10), and save them to `.xenon/pages/<id>.html`
- [x] Record skipped and unavailable items; failures never block the draft

## Prompt
- [x] Replace the `plane issues view` hint with the "Ticket materials" block (omitted when empty)
- [x] Add the read-and-cite sentence to `SYSTEM`

## Wire-up
- [x] Pass the existing `Plane` instance into `new Draft(...)` in `server.ts`
- [x] Add tests 1-11 from the spec to `tests/draft.test.ts`

## Verification
- [x] AC1: an attachment is saved and listed in the prompt
- [x] AC2: a linked page is saved and listed with its title
- [x] AC3: a pasted page URL is fetched with the URL's project UUID
- [x] AC4: a page that is both linked and pasted is fetched once
- [x] AC5: a pasted URL from another workspace is ignored
- [x] AC6: `.xenon/` is git-ignored
- [x] AC7: a re-draft leaves no stale files
- [x] AC8: a `view` failure or page `not_found` still produces a draft with the item marked unavailable
- [x] AC9: items over the caps are skipped and listed
- [x] AC10: a blocked label makes no Plane calls
- [x] AC11: no materials means no materials block
- [x] AC12: `npm test` and the build pass
- [x] Record Updates: (1) review the complete implementation; (2a) if it matches the planned entries below, append them verbatim to `.agents/RECORD.md`; (2b) if the implementation diverged, do not write a wrong entry, and surface the divergence in the final summary instead.
  - `- (draft) Drafting downloads a ticket's Plane attachments, linked pages and Plane page URLs found in its description into an untracked folder in the ticket's worktree, where the draft agent and the session both read them.`
  - `- (draft) Ticket attachments and pages are fetched only when drafting, never on Sync.`

## Manual checks
- [ ] Draft FRONTENDWO-2 in the real app: the brief cites the ERF Cancel Request page and `xenons-vault.png` under `.xenon/`, and the session can `Read` both
- [ ] Paste a Plane page URL into a test ticket's description, re-draft, and confirm the brief cites that page
