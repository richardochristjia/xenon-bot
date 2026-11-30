# Drafts read Plane attachments and pages

Tier M (3 source files, no sensitive path). See `tier.md`.

## Problem

The draft agent only sees the ticket title and description HTML (`src/server/draft.ts:97-101`). Its prompt tells it to run `plane issues view`, but its tools are only `Read/Grep/Glob` (`draft.ts:29`), so it cannot. Ticket attachments, pages linked in the ticket's Pages section, and Plane page URLs pasted into the description never reach the draft agent or the forge session. Tickets like FRONTENDWO-2 keep their real spec in a linked page, so the brief is drafted blind.

## Solution

- On Draft, after the label rule passes and the worktree exists, and before `runAgent`, Xenon fetches ticket materials into `<worktree>/.xenon/`. The draft agent stays read-only and reads them with `Read`. The forge session runs in the same worktree (`ensureWorktree` is keyed by ref), so it sees the same files.
- `.xenon/` holds a `.gitignore` containing `*`, so git ignores the whole folder. The real repo's `.git/info/exclude` is never touched. The folder is deleted and rebuilt on every draft, so no stale files remain.
- One `plane issues view <ref>` call returns `assets[]` (`id`, `name`, `mime_type`, `size`), `page_links[]` (`page_id`, `page_title`) and `body_html`. `issues list --all` (used by Sync) does NOT return assets or page links, so the fetch happens at draft time only.
- Attachments: `plane issues assets download <ref> --asset <id> --output <dir>/` writes the raw file under its asset name, and its JSON `output` field holds the written path. Download to `.xenon/attachments/`. Cap: 10 files and 20 MB total, in `assets[]` order. Any asset over the cap is not downloaded and is listed as skipped (name and reason).
- Pages: collect page ids from `page_links` first, then from Plane page URLs in the description HTML. Match the path `/<workspace>/projects/<project-uuid>/pages/<page-uuid>`, ignoring the host. Only links whose workspace equals `cfg.plane.workspace` count. Dedupe by page id. Cap: 10 pages total, extras listed as skipped. Fetch each with `plane pages view <page_id> --project <p>`. `<p>` is the configured project for `page_links` and the project UUID from the URL for pasted links (probe: `--project` accepts the UUID, so cross-project pages in the same workspace work). Save `body_html` to `.xenon/pages/<page_id>.html`.
- Failures never block the draft. If `view` fails, the prompt says the ticket materials could not be loaded. If a download or page fetch fails (for example `not_found`), that item is listed as unavailable. The agent is told to raise unavailable items as open points.
- Prompt: replace the dead `plane issues view` hint in `runAgent` with a "Ticket materials" block: each fetched file's path relative to the worktree (`.xenon/...`), with the name/mime or page title, plus the skipped and unavailable lists. Omit the block entirely when there are no materials and no failures. Add one sentence to `SYSTEM`: read the listed ticket materials before drafting and cite their paths in the brief.
- When the label rule blocks the ticket, no Plane calls are made.
- Out of scope: ticket comments, images embedded in the description or in pages, following links from inside a page, and anything at Sync time.

## Files

- `src/server/plane.ts`: let `run()` take an optional project override. Add `view(ref)`, `downloadAsset(ref, assetId, dir)` and `page(pageId, project?)`, following the existing arrow-method style.
- `src/server/draft.ts`: add an optional `Plane`-shaped dependency to the `Draft` constructor (a narrow interface with the 3 methods above, so tests inject a fake). Add the fetch step and the materials block in the prompt, and update `SYSTEM`.
- `server.ts:46`: pass the existing `Plane` instance into `new Draft(...)`. Check how `Plane` is already constructed in `server.ts` and reuse that instance.
- `tests/draft.test.ts`: new cases (see the test plan). Existing constructor calls must keep working: put the new parameter last and make it optional, or update every call site.

## Acceptance criteria

1. A ticket with an attachment: the file is in `<wt>/.xenon/attachments/`, and the agent prompt lists `.xenon/attachments/<name>`. Check: test 1.
2. A page in the Pages section is saved to `.xenon/pages/<id>.html`, and the prompt lists its title and path. Check: test 1.
3. A Plane page URL in the description is fetched with the project UUID taken from the URL. Check: test 2.
4. A page that is both linked and pasted is fetched once. Check: test 3.
5. A pasted page URL from another workspace is ignored. Check: test 4.
6. `.xenon/` is git-ignored: `git check-ignore .xenon/x` succeeds in a temp git repo after the fetch. Check: test 9.
7. A re-draft removes files from the previous draft. Check: test 8.
8. A `view` failure or page `not_found` still saves a draft, and the prompt marks the item unavailable. Check: tests 5 and 6.
9. Items over the caps are not fetched and are listed as skipped. Check: test 7.
10. The label rule blocking a ticket makes zero Plane calls. Check: test 10.
11. No materials: the prompt has no materials block. Check: test 11.
12. `npm test` and the build pass.
- manual: in the real app, draft FRONTENDWO-2. The brief cites `.xenon/pages/570c3993-....html` (ERF Cancel Request) and `.xenon/attachments/xenons-vault.png`. Start the session and confirm Claude can `Read` both.
- manual: paste a Plane page URL into a test ticket's description, re-draft, and confirm the brief cites that page.

## Risks

- Pasted-URL format is inferred from the page's own `url` field (`http://<host>/<workspace>/projects/<uuid>/pages/<uuid>`). No real pasted link was tested. If Plane's editor stores links differently, those pages are missed and the draft still runs.
- Asset names from Plane go into file paths. Sanitise them with `basename`, and reject empty, `.` or `..` names, so a crafted name cannot write outside `.xenon/attachments/`. Prefer the CLI's `output` path, and pass a directory, never a joined file path.
- Large pages or many files make the prompt longer, but only paths go in the prompt and the agent decides what to `Read`. The caps bound the disk use.
- Binary attachments the `Read` tool cannot parse (xlsx, docx) are still listed by name. The agent may report them as unreadable.
- Each draft adds one `view` call plus up to 20 downloads or page fetches.

## Test plan

`tests/draft.test.ts` uses a fake Plane (records calls, returns canned JSON, writes small files) and a real temp folder as the worktree (`mkdtemp`). Use a temp git repo for test 9.

| # | Setup | Expect |
|---|---|---|
| 1 | 1 asset + 1 page link | both files on disk, both in the prompt |
| 2 | description has a page URL with another project UUID | `page()` called with that UUID, file saved |
| 3 | same page linked and pasted | fetched once |
| 4 | page URL with another workspace | ignored |
| 5 | `page()` throws `not_found` | draft saved, page listed unavailable |
| 6 | `view()` throws | draft saved, prompt says materials unavailable |
| 7 | 12 assets, or one asset of 25 MB; 12 pages | caps applied, the rest listed as skipped |
| 8 | re-draft with one asset fewer | old file gone |
| 9 | temp git repo worktree | `git check-ignore .xenon/x` exits 0 |
| 10 | no label | no Plane calls |
| 11 | no assets, no pages | no materials block |

Run: `npm test` (and the repo's build/typecheck script from `package.json`).
