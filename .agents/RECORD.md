# The Record

A curated list of factual, scoped statements asserting the application's **current** state. Authoritative for the present, never the future.

The planner consults this file before proposing a plan. If a feature **contradicts** an entry here, the contradiction is surfaced before the plan proceeds. If a feature **establishes a new high-level fact**, a verbatim entry is proposed for human approval as part of the plan. You may edit the RECORD, but only after presenting the changes to a human and getting human approval.

## Why This File Exists

A planner reads this file _instead of_ reading the code, so an entry earns its place only by being **expensive to re-derive** — a decision, a boundary, a user-visible behavior, or a fact whose only copy is scattered across several files.

If a reader could recover the fact from one grep or one file read, it does not belong here. Most things do not belong here. The list is expected to be short, and adding an entry is a claim that the fact is not already obvious from the code.

Deleting an entry is always safe; a planner that needs it will find it. A record that grows to mirror the codebase costs every future planner and goes stale within weeks.

## Format Rules

- **Factual.** Assert how things are _now_. Never future intent ("we will...", "should..."). Each entry is the current state of the application.
- **Durable.** Every entry must survive a routine change. Apply the **rename test**: if the codebase renamed this thing tomorrow — a config key, a crate, a type, an actor, an event, a schema version — would the entry be false? If yes, it is not a fact about the application; it is a fact about today's source tree. Delete it.
- **Scoped.** Name what each entry applies to — repo, app, frontend, or a named subsystem. An unscoped fact (e.g. "uses Fossil") is ambiguous: is that the repo, or the app's supported VCS list? Always disambiguate.
- **High-level.** One-liners (a few sentences at most). Capture decisions and facts a planner needs, not implementation minutiae.
- **Single tag.** Each entry carries exactly one subsystem tag as a `(tag)` prefix: `- (tools) The bash tool runs...`. One entry, one tag — this keeps tag usage a meaningful coverage metric (a tag growing large signals over-specification or a tag that should split). If you cannot decide between two tags for an entry, that is a signal to **re-evaluate the entry itself**, not to assign both. Use `(tag)` rather than `[tag]` to avoid colliding with markdown task-list (checkbox) syntax.
- **Tag subsystem scope.** It's not always obvious what tag to use for a given record entry. Pick based on existing tags or somewhat related subsystem. As particular tags start to become numerous, evaluate whether a new tag (subsystem) should be created based on the content of the tags. It's normal for subsystems to form after-the-fact so feel free to propose re-tagging of existing records.
- **Singular concept.** Each entry should be a single sentence and only concerned with a single concept. Prefer multiple entries versus combining many things into one.

## Templates

| Pattern     | Form                                                             | Example                                                                                             |
| ----------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| State       | `[Scope] currently [does X / is Y].`                             | "(TUI) The TUI's first screen at startup is the chat screen."                                       |
| Persistence | `[Scope] persists [what] to [where].`                            | "(sessions) Sessions persist to SQLite."                                                            |
| Flow        | `[Input/event] is handled by [actor/subsystem], which [action].` | "(tools) File edits route through the `edit` tool, which requires a unique match or `replace_all`." |
| Boundary    | `[Scope] is bounded by [constraint].`                            | "(projects) Project discovery walks ancestors until a VCS root or `$HOME`, whichever comes first."  |

## Absence

A missing record, or an un-recorded area, simply means the list has no entry there yet. Absence is not a constraint — it is an open question, and a feature that fills a gap may establish the first entry for that area (proposed for human approval as part of the plan).

## Editing

Entries are added or amended **only with human approval**.

---

- (queue) The ticket queue lists every ticket of Plane project Frontend Work, read through the `plane` CLI on Sync, with Done, Cancelled and skipped tickets in a read-only Closed group.
- (queue) A ticket's repo is chosen by its single Plane label, matched against the label-to-repo config.
- (queue) Tickets sort by waiting-on-you first, then running, then Plane priority, then most recent update.
- (draft) The draft agent runs through the Agent SDK with only read-only tools and never edits files.
- (draft) Drafting starts only when the user asks for it on a ticket, never on Sync.
- (draft) Drafting is never blocked by who belongs to Plane project Frontend Work.
- (sessions) Each approved ticket runs one `claude` CLI session in a pty, inside its own git worktree.
- (sessions) Sessions start through a session-runner interface whose only implementation runs `claude` on the host.
- (sessions) The worker is bounded by a configured session cap, two by default, and further approvals wait in line.
- (sessions) Sessions, the draft agent and the codebase chat receive only an allowlisted set of environment variables.
- (sync) A session starts from a freshly fetched `origin/development`, never from a local branch.
- (status) Session status comes from Claude Code hooks passed to each session through `--settings`.
- (status) Subagent hook events never change a session's status.
- (plane) The app writes to Plane only after the human approves a ticket's prompt.
- (delivery) Pull requests are opened by ship-plan inside the session, and the worker finds them through the Gitea API by branch prefix.
- (delivery) Every pull request targets `development`, and a pull request found with another base is flagged for retargeting.
- (server) The app is served through an HTTPS reverse proxy and refuses to bind a non-loopback address while no login is configured.
- (auth) Login is handled by verifying a Plane API token against Plane's current-user endpoint, which must match the configured owner or a member of Plane project Frontend Work.
- (auth) Members of Plane project Frontend Work sign in as viewers, who can read every page except Settings and whose only action is asking the codebase chat.
- (auth) A session's role is derived on every request from the configured owner and the Frontend Work member list stored by the last Sync.
- (auth) Viewers watch session terminals read-only, and their keystrokes and resizes never reach the session.
- (auth) The app keeps its own session cookie and never stores the Plane token used to log in.
- (billing) Sessions, the draft agent and the codebase chat authenticate with the owner's Claude subscription token, and `ANTHROPIC_API_KEY` is never passed to them.
- (audit) The app persists every login, approval, external write, session start or stop, and codebase chat question to an audit log with actor and time, never the question text.
- (deploy) The app runs on a company server for one owner, with read-only viewers drawn from Plane project Frontend Work.
- (state) The app persists tickets, drafts, sessions and milestones to SQLite.
- (draft) Xenon shows draft failures immediately and keeps them in Notifications.
- (draft) The draft agent returns a plain-text brief that maps the ticket to the relevant code and never names a skill.
- (sessions) A new session starts with `/forge` and the drafted brief typed into Claude's input but not sent, so the human starts planning by submitting it.
- (sessions) Sessions run Claude with its inline terminal renderer, never fullscreen, so the browser terminal keeps its own scrollback.
- (sessions) After a server restart, sessions that were running resume automatically up to the session cap, and the queue then fills any free slots.
- (sessions) A session that ended without a PR or was interrupted by a server restart offers Resume, which continues the same Claude conversation, and Start over, which begins a new one with the brief.
- (sessions) Resuming a session that never received a prompt starts it fresh with the brief prefilled, because Claude keeps no conversation before the first prompt.
- (sessions) Xenon never stops a session on its own, and a session ends only when Claude exits or the owner ends it.
- (sessions) The owner can end a live session from the Sessions page once its ticket has a pull request or is Done or Cancelled in Plane, which stops Claude and frees its slot.
- (sessions) A session on a ticket that is Done or Cancelled in Plane ends as ended, never failed, even without a pull request.
- (sessions) A session the owner ended offers Resume, which continues the same Claude conversation in the same worktree.
- (auth) Signed-out requests reach only the login page, the login endpoint, Next.js static assets, the app icon and the Claude Code hook endpoint.
- (home) On desktop viewports that fit the side-by-side layout, Agents Home locks page scroll and only the active ticket tab body scrolls.
- (home) The Agents Home ticket panel defaults to Plane tickets and remembers its active tab for the browser session.
- (home) The Agents Home peek previews agent output without sending input to the session.
- (home) Agents Home and its Plane ticket count show only open tickets.
- (draft) Drafting downloads a ticket's Plane attachments, linked pages and Plane page URLs found in its description into an untracked folder in the ticket's worktree, where the draft agent and the session both read them.
- (draft) Ticket attachments and pages are fetched only when drafting, never on Sync.
- (draft) The draft agent never asks questions, and clarifying questions are left to `/forge` in the session.
- (chat) The codebase chat is a floating panel in the app shell, available on every signed-in page and expandable to full screen.
- (chat) The codebase chat answers questions about one configured project through the Agent SDK with only read-only tools and never edits files.
- (chat) The codebase chat reads a dedicated detached worktree of the project's base branch, never the owner's working copy.
- (chat) The chat worktree's sparse checkout leaves out secret-shaped files such as env files, keys, certificates and keystores.
- (chat) A hook denies every chat agent tool call whose resolved path is outside the chat worktree.
- (chat) The codebase chat explains how credentials are handled but refuses to reveal credential values.
- (chat) Chat answers stream only on the asking request, never over the shared event bus.
- (chat) Chat transcripts persist to Claude's session store on the server, including file contents the agent read.
- (chat) The server resumes a chat thread only for the user who started it.
- (chat) Chat threads persist to the `ask_threads` table with their questions, masked answers and the steps the agent took.
- (chat) Each user can list and reopen only their own chat threads.
- (chat) Chat threads are bounded by 30 days and 50 per user, and no one can delete them.
- (chat) A chat thread whose Claude conversation is gone stays readable but can't be continued.
- (chat) The codebase chat is bounded by one running answer per user and two across all users.
- (workflow) The Session page shows each session's run as swimlanes of skills, questions and helper steps behind a Terminal | Workflow | Graph switch.
- (workflow) The session workflow is built on request from the session's Claude transcript, its subagent files and the run's tier.md and run-state.md, and is never stored.
- (workflow) The session workflow sends the browser step names, models, times, states and at most 200 masked characters of each handoff, never full prompts or tool output.
- (workflow) The session workflow is read-only and offers no approve, reject or stop actions.
- (workflow) A session whose transcript Claude has deleted shows its workflow as gone.
- (graph) The Session page shows each session as a live agent graph of its agents and tools behind a Terminal | Workflow | Graph switch.
- (graph) The agent graph opens from the session's Claude transcript and subagent files, then updates live from the session's Claude Code hooks.
- (graph) The agent graph is never stored.
- (graph) The agent graph sends the browser masked short tool labels, call counts, models and times, never tool inputs or outputs.
- (graph) A live subagent's parent is the oldest unmatched Agent call of its type until its first tool call, when the subagent's meta file confirms it.
- (graph) Tools leave the graph after 60 seconds without calls or with their last caller, and finished subagents leave after 30 seconds.
