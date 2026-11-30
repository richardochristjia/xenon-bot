# Review: codebase-chat (interrogate, 4 angles, tier L)

Base 04d8ece..HEAD. Reviewers: correctness, security, structure, tests (all sonnet, read-only). Proof scripts live in the session scratchpad (p.mts, t.mts, setup.sh, mut.sh, mut2.sh). Each reviewer ran against the real src/server/ask.ts, or a scratch copy; the checkout was not touched.

## Act on (4)

1. Slot leak if askRoute throws after priming the generator. src/server/ask.ts:216-224 (cap bookkeeping :150-155). [correctness]
   Proof: p.mts case 2, a db whose `audit` throws. Output: `askRoute threw: TypeError`, then `next ask: 429 busy`. The generator is never returned, so `finally` never runs. Two leaks block all users (MAX_TOTAL=2).
   Fix: wrap everything after `gen.next()` in try/finally with `await gen.return(undefined)`. Add a test with a throwing audit.

2. SECRET_GLOBS lets common secret files into the sparse worktree. src/server/ask.ts:16-21. [security]
   Proof: setup.sh committed files to a scratch repo, applied the exact globs, and checked out. These survive: id_rsa, id_ed25519, .netrc, .htpasswd, .pypirc, *.pfx, *.p8, *.tfstate, kubeconfig, service-account.json, firebase-adminsdk.json, wp-config.php, application-prod.properties, appsettings.Production.json, .yarnrc.yml. pathGuard allows them (inside root), so Read/Grep can show them.
   Fix: extend the exclude list (id_*, .netrc, *.pfx/.p8/.ppk, *.tfstate*, kubeconfig*, *service-account*, *adminsdk*, .htpasswd, .pypirc, wp-config.php, appsettings.*.json, application-*.properties). Add each to the sparse-rules test.

3. Per-user cap (AC6) is not truly tested. tests/ask.test.ts:148-157. [tests]
   Proof: removing `(this.running.get(a.user) ?? 0) >= MAX_USER ||` at ask.ts:147 leaves 16/16 green. The total cap fires first in the test.
   Fix: a case with only u1 running, then a second u1 ask expecting 429.

4. Path-prefix check (AC1) has no sibling-directory case. ask.ts:58, tests/ask.test.ts:24-31. [tests, security-relevant]
   Proof: changing `startsWith(realRoot + sep)` to `startsWith(realRoot)` leaves 16/16 green.
   Fix: add `denied("Read", {file_path: root + "-evil/x"})`.

## Consider (9)

- Glob/Grep `badPattern` misses brace forms (`{/etc/passwd,x}`, `{..,x}/*`) and patterns through an in-repo symlink dir (`linkdir/*`). ask.ts:61, 68-69. [security] Proof: t.mts shows the hook returns allow for each. Exploitability through the real SDK is UNPROVEN. Cheap fix: reject `{`, `}` and `..` anywhere in a pattern; set `core.symlinks=false` for the ask worktree.
- maskSecrets misses common shapes. ask.ts:77-84. [security] Proof: t.mts leaves `postgres://u:p4ssw0rd@h/db`, `ghp_`, `xoxb-`, `AIza`, `Bearer`, `password='hunter2'` and zero-width splits unmasked. Tradeoff: more patterns means more over-masking (known). Secondary to Act-on 2.
- Rate-limit loop and SDK options are duplicated from draft.ts, and three exports were added to share them. ask.ts:166-202 against draft.ts:165-185. [structure] Proof: grep shows the same branches in both files. A shared helper would let the exports go private again.
- No wall-clock timeout on an ask. `threads` grows without bound, and two viewers can lock out everyone through MAX_TOTAL. ask.ts:125, 146-147, 158-206. [security] UNPROVEN, read from code.
- `ensure()` failure escapes as a raw throw and becomes a generic 500. ask.ts:159, server.ts:148. [correctness] Proof: p.mts case 1. Caps are released, so this is UX only.
- LineMasker drops text after an END marker on the same line. ask.ts:105-108. [correctness] Proof: p.mts case 3 turns `...KEY----- see config.ts:4` into `[hidden]`. No leak, only lost text.
- Test gaps for the `assistant.error === "rate_limit"` branch (AC9). [tests] Proof: mutating the branch to `false` leaves 16/16 green.
- Test gaps for the `blocked` event, the abort path (:200), the `idle` flag (:148) and the byProject decrement (:154). [tests] Proof: each mutation leaves 16/16 green.
- API-key assertion (AC4, tests/ask.test.ts:130) never sets the variable. [tests] A forwarding mutation survived with the variable unset. UNPROVEN on a machine that has the key set.

## Noted (8)

- AskWidget: a cancelled drag may swallow the next click (:102-109, :176). `up` can read a stale `free` on a fast flick (:102-104). Both UNPROVEN and need a browser. Touch drag is already known untested.
- `tool` events stream the raw path and pattern without masking (ask.ts:184-185). UNPROVEN. The values are already known to the model.
- A resumed thread is not scoped to its project (ask.ts:136-145). UNPROVEN, and the same user could already read both projects.
- The worktree `.git` gitfile is readable and shows the server path (ask.ts:67-68). Proven, but it only leaks the filesystem layout.
- Widget unit coverage for 429/410/403 and abort-on-unmount is absent. Covered by e2e only.
- The symlink test may pass because of the macOS /var symlink (tests/ask.test.ts:15-27). UNPROVEN.
- Loose `any` on the hook input and the SDK options (ask.ts:65, 167).
- ask.ts is 225 lines with several responsibilities, and AskWidget has about 12 useState calls. Not defects.

## Dismissed (3)

- Route handler lives in ask.ts and wraps abort twice (ask.ts:161-164, server.ts:94): style only, unproven, behaviour is unchanged.
- `SECRET_GLOBS` exported but unused elsewhere: trivial.
- Two equivalent mutants in withRepoLock (`then(fn, fn)` vs `then(fn)`): behaviour is the same.

## Agreement map
There was no overlap between angles. Security and tests both touch path containment (Act-on 4) and cap logic (Act-on 3, with the correctness leak in Act-on 1). The draft.ts read-outside-repo gap was not re-raised (out of scope).

## Open
- Not run: tests/ac-server.test.ts, e2e, tests/core.test.ts (dev server holds 4600). The reviewers never ran the real SDK, so the Glob/Grep brace and symlink behaviour is unconfirmed.
- Linux case-sensitivity of the sparse rules is untested.

## Blast radius
Source: .plans/codebase-chat/context-pack.md (files, "Do not re-derive"). Proof script: scratchpad/br/t.mts (real worktree.ts, scratch repo).

### Act on
1. `withRepoLock` has no timeout, so one stuck ask blocks every ticket session on that repo. src/server/worktree.ts:14-18, 26; ask.ts:30-45. Before this change a ticket's `git fetch` was independent of other work. Now `ensureWorktree` queues behind askWorktree's fetch/checkout, and a never-settling fn stalls the chain for good. Proof: t.mts holds the lock with a never-resolving fn; `ensureWorktree(T-2)` printed `BLOCKED 3s` (the same call printed `ok` with the lock free). Likelihood is low to moderate (a hung git fetch over a flaky network, or a huge checkout). Cost is high: sessions for that repo cannot start. Fix: put a timeout on the git calls in withRepoLock (execFile `timeout`) so the chain always moves on.

### Cleared
- viewerBlock carve-out (auth.ts:28): only exact `POST /api/ask` passes. `/api/ask/`, other methods and other /api paths still return 403 for viewers (core.test cases :166). server.ts:92 also requires a session, so signed-out users still get 401 from `auth.gate`, and the foreign-Origin check runs first (server.ts:89-90). Proof level: read, plus the existing tests (not run here, dev server holds 4600).
- No other code enumerates worktreeRoot, so the new `_ask` directory next to ticket refs is not picked up by session recovery or cleanup (grep of src and server.ts: only doctor.ts and worktree.ts use it).
- Shell.tsx adds one `<AskWidget/>` inside Frame; no existing props or markup changed. globals.css only adds `.ask-*` selectors, none overrides an existing rule.
- z-index: widget dock 40, panel 45; existing toasts 50 and the scrim 60 stay above, popovers 20 below. Toasts (right:16 bottom:16) and the right-side launcher (right:24 bottom:24) overlap in the corner by position, but toasts win by z-index.

### Unconfirmed
- Visual overlap of the launcher with existing bottom-corner controls (terminal input, ticket action bars) on real screens: needs a browser pass; not run.
- Same-ref concurrent `ensureWorktree` still races on the `existsSync` check outside the lock (worktree.ts:23). Unchanged from before, so not caused by this change.

### Open
- Did not run core.test, ac-server.test or e2e (dev server holds 4600 and .next/dev).
