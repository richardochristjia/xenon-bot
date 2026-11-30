# Falsify: codebase-chat (tier L)

Read-only. Source: review.md must-fix list, ask.ts and worktree.ts as of HEAD.

1. fix: cap slot leaks if askRoute throws after `gen.next()` (correctness). Run shows 429 busy after a throwing audit; `audit` is a sync sqlite insert that can fail (busy/full), and 2 leaks (MAX_TOTAL=2) lock out every user until restart: wrong state, not a message. Cheapest: wrap the code after `gen.next()` in try/finally calling `await gen.return(undefined)`. Test: ask.test.ts, db whose audit throws, then next ask is not 429 (fails now, passes after).
2. fix, narrowed: SECRET_GLOBS misses common secret files (security). Proven by committed-file checkout; attacker path is a viewer asking the agent to read them. Data-only change, no new rule. Add: `!id_*`, `!.netrc`, `!*.pfx`, `!*.p8`, `!*.tfstate*`, `!kubeconfig*`, `!*service-account*`, `!*adminsdk*`, `!.htpasswd`, `!wp-config.php`. Leave out application-*.properties, appsettings.*.json, .yarnrc.yml (config files, mostly not secret; narrowing avoids over-hiding code answers). Test: add each name to the existing sparse-rules test.
3. fix: per-user cap never the deciding check (tests). Proven: removing the user clause leaves 16/16 green. Cheapest: one case with only u1 running, second u1 ask expects 429. Fails under the mutation.
4. fix: no sibling-path test (tests, security-relevant). Proven: dropping `+ sep` leaves 16/16 green. Cheapest: `denied("Read", {file_path: root + "-evil/x"})`. Fails under the mutation.
5. leave open: withRepoLock has no timeout (blast radius). Defensive check; nothing shows it's needed. The run uses a synthetic never-resolving fn, not a real hung git. A hung fetch means the network is already stuck, and the ticket's own fetch would hang the same way before this change. Ask fetches at most every 10 min. If it shows up, the cheapest fix is `{timeout: 60_000}` on the git calls (execFile option, no new rule).

## For the fixer
1, 2 (narrowed list), 3, 4.

## For the user
None.

## For the PR's open findings
- withRepoLock has no timeout: a hung ask git call could delay ticket worktree creation on that repo; unproven with real git.

## Dismissed
None.
