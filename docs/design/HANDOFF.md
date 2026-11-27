# xenon-bot dashboard: UI handoff

Spec for building the xenon-bot web dashboard. It is stack-agnostic: it describes screens, components, data, behaviour and tokens, not a framework.

**Source of truth for visuals:** the reference files in `design-reference/` (one file per screen). See `design-reference/README.md` for how to read them. The same screens live on the design canvas (owner access only): https://claude.ai/artifact/9fJaxK2B9DwHb75gyymhq1

| # | Screen | Reference file |
|---|---|---|
| 01 | Agents (home) | `design-reference/Monitor.dc.html` |
| 02 | Queue | `design-reference/Main.dc.html` |
| 03 | Ticket detail: Gate 1 prompt review | `design-reference/Ticket-Gate1.dc.html` |
| 04 | Ticket detail: Needs info | `design-reference/Ticket-NeedsInfo.dc.html` |
| 05 | Session | `design-reference/A-Session.dc.html` |
| 06 | Projects & settings | `design-reference/Settings.dc.html` |
| 07 | States: empty, loading, errors (S1 to S10) | `design-reference/States.dc.html` |
| 08 | Agent crew + `Avatar` component | `design-reference/Avatars.dc.html`, `design-reference/Avatar.dc.html` |

When this document and a screen disagree on layout or copy, the screen wins. When they disagree on behaviour or data, this document wins.

---

## 1. Product in one paragraph

One developer, on localhost, keeps a queue of Plane tickets in the project **Frontend Work**. Each ticket carries one label naming a code repo. **Sync** pulls open tickets. **Xenon**, a read-only draft agent, reads each ticket and its repo and proposes a prompt. The developer edits and approves it (**Gate 1**). The app starts a real Claude Code terminal session in its own git worktree, run by one of five slot agents (the noble crew). The agent plans with the developer in the terminal; the developer approves the plan (**Gate 2**). The agent builds, opens a Gitea PR, and the app posts the PR link back to Plane.

**The developer's time is the bottleneck.** Every screen must make obvious what is waiting on them.

### Principles
- **Waiting on you first.** Amber is reserved for "waiting on you" and the two gates. Nothing else uses amber.
- **Calm and dense.** Dark by default, no decorative gradients, no hero sections. Details live on detail pages, not on the home screen.
- **Two signals, never confused.** A ticket's *milestone* (where it is in the pipeline) and a session's *status* (what the agent is doing right now) are always shown separately.
- **Keyboard first.** Every common move has a shortcut, and shortcuts are shown next to the controls.
- **Errors never block.** Show stale data with a label rather than an empty screen.

---

## 2. Information architecture

| Route (suggested) | Screen | Notes |
|---|---|---|
| `/` | Agents (home) | Default landing page |
| `/queue` | Queue | Full ticket list, filters, search |
| `/tickets/:ref` | Ticket detail | Renders the Gate 1 or Needs info variant by milestone; other milestones show ticket info plus a link to the session |
| `/sessions/:ref` | Session | Opens the tab for that ticket's session; `?split=:ref2` for split view |
| `/settings` | Projects & settings | `#projects` anchor for the projects table |

### Global shell (every screen)
- **Left rail, 64px**, top to bottom:
  - Xenon avatar as the logo (static).
  - Agents: shows an amber badge with the waiting count.
  - Queue
  - Sessions
  - Projects (goes to `/settings#projects`)
  - Settings
  - The active item gets a `#1B2230` background and `aria-current="page"`.
- **Page header**, height about 64px: title plus subtitle on the left, page actions on the right. On Agents and Queue the actions are the capacity meter, last-synced time, Sync button and notification bell.
- **Notification bell:** opens a popover (340px) listing notifications, with "Mark all read". The unread count shows on the bell.
- **Toasts:** bottom-right, non-blocking. Used for write-back failures and similar events.

---

## 3. Domain model

Field names are suggestions. Types are TypeScript-like for clarity only.

```ts
type Milestone =
  | 'new' | 'drafting' | 'needs_info' | 'prompt_ready'   // prompt_ready = Gate 1
  | 'planning' | 'plan_ready'                            // plan_ready = Gate 2
  | 'shipping' | 'pr_open' | 'done' | 'failed';

type SessionStatus = 'working' | 'waiting_on_you' | 'idle' | 'ended';

type Priority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

interface Ticket {
  ref: string;               // "FRONTENDWO-12"
  planeId: string;
  title: string;
  descriptionHtml: string;   // rendered from Plane HTML, sanitised
  labels: string[];          // Plane labels
  projectLabel?: string;     // resolved single project label, if exactly one
  priority: Priority;
  planeState: string;        // "Todo", "In Progress", ...
  assignees: { id: string; initials: string; name: string }[];
  createdAt: string; updatedAt: string; lastActivityAt: string;
  milestone: Milestone;
  milestoneHistory: { milestone: Milestone; at: string }[];
  queuePosition?: number;    // set when approved but no slot is free
  sessionId?: string;
  draftId?: string;
  blockReason?: BlockReason; // when milestone = needs_info
  pr?: { number: number; title: string; url: string; target: string; state: 'open' | 'merged' | 'closed' };
}

type BlockReason =
  | { kind: 'multiple_labels'; labels: string[] }
  | { kind: 'no_label' }
  | { kind: 'unclear'; detail: string };  // e.g. title only, no description

interface Draft {                 // produced by Xenon
  id: string; ticketRef: string;
  skill: 'forge' | 'diagnose-bug';
  model: string;                  // "sonnet", "opus", ...
  confidence: 'low' | 'medium' | 'high';
  openQuestions: string[];
  filesLookedAt: string[];
  proposedPrompt: string;         // original draft
  editedPrompt?: string;          // user's edit, autosaved
  planeComment?: string;          // for needs_info drafts
  createdAt: string;
}

type AgentId = 'he' | 'ne' | 'ar' | 'kr' | 'rn';   // slot agents; 'xe' = Xenon (draft agent)

interface Session {
  id: string; ticketRef: string;
  agent: AgentId; slot: 1 | 2 | 3 | 4 | 5;
  status: SessionStatus;
  currentTool?: string;           // "Bash: bun test", "Edit: LeaveForm.vue"
  lastOutputLine: string;         // one-line live preview
  worktreePath: string;
  branch: string;                 // "xenon/FRONTENDWO-12-leave-end-date"
  repo: string; baseBranch: string;  // "development"
  review?: { kind: 'questions' | 'plan'; url: string; thumbnailUrl: string; openedAt: string; waiting: boolean };
  writebacks: PlaneWriteback[];
  startedAt: string; endedAt?: string; exitCode?: number;
}

interface PlaneWriteback {
  id: string; kind: 'state' | 'comment';
  summary: string;                // "State → In Progress", "Comment: PR #214 link"
  at: string; ok: boolean; error?: string;  // "502"
}

interface Project {
  planeLabel: string; repoPath: string; giteaRepo: string; baseBranch: string;
  stack: string; color: string;   // see project colours (5.3)
  health: { repoFound: boolean; labelInPlane: boolean; giteaReachable: boolean };
}

interface Notification {
  id: string; kind: 'waiting' | 'error' | 'success' | 'info';
  title: string; body: string; ticketRef?: string; at: string; read: boolean;
}
```

### Derived values
- **Waiting on you** is true when:
  - `milestone ∈ {prompt_ready, plan_ready, needs_info}`, **or**
  - the ticket's session `status === 'waiting_on_you'`, **or**
  - the session has `review.waiting === true`.
- **Capacity** is `running / maxConcurrent`, where running means sessions whose status is not `ended`, plus the count of queued tickets.
- **Default sort**, used on the Agents "Needs you" list and in the Queue:
  1. waiting on you
  2. running
  3. everything else, by priority (urgent, high, medium, low, none) and then by `updatedAt` descending

  Within "waiting on you", sort by priority, then by oldest wait first.

---

## 4. Status system

### 4.1 Milestones (pipeline position)
The track has 8 visible steps: New, Drafting, Prompt ready (Gate 1), Planning, Plan ready (Gate 2), Shipping, PR open, Done. Needs info branches off Drafting, and Failed can end any running step.

| Milestone | Label | Colour role | Track behaviour |
|---|---|---|---|
| new | New | neutral | step 0 |
| drafting | Drafting | running (blue) | step 1 |
| needs_info | Needs info | **waiting (amber)** | step 1, amber |
| prompt_ready | Gate 1 · Prompt ready | **waiting (amber)** | step 2 (gate segment) |
| planning | Planning | running, or amber if the session is waiting | step 3 |
| plan_ready | Gate 2 · Plan ready | **waiting (amber)** | step 4 (gate segment) |
| shipping | Shipping | running | step 5 |
| pr_open | PR open | success (green) | step 6 |
| done | Done | success, dimmed row | step 7 |
| failed | Failed | failure (red) | current step red |

**Track component:** 8 segments with a 2px gap, 9 to 12px wide and 4 to 6px tall. Gate segments are wider (14 to 18px). Completed segments are `#56657A`, the current segment uses its role colour, and future segments are `#262D37`. Future gate segments get a 1px inset amber-brown ring (`#6B5423`).

### 4.2 Session status (live)
| Status | Chip | Chip colours | Avatar motion |
|---|---|---|---|
| working | `working · {currentTool}` in monospace | bg `#152742`, text `#9CC2FF` | bob, 0.7s |
| waiting_on_you | "Waiting on you" (or "Review waiting") | bg `#3A2C0F`, text `#F7C46A`, diamond dot | sway, 1.6s, plus amber "!" badge |
| idle | "Idle" | bg `#1E242C`, text `#AEB7C2` | slow breathe, eyes closed, floating "z" |
| ended | "Ended" | neutral outline | none |

Never use colour alone. Every chip has a shape (a diamond for waiting, a dot otherwise) plus text.

---

## 5. Design tokens

### 5.1 Dark theme (default)
| Token | Value | Use |
|---|---|---|
| `bg.app` | `#0E1116` | page background |
| `bg.rail` | `#0A0D11` | left rail |
| `bg.surface` | `#11151B` | cards, rows |
| `bg.surface-2` | `#131820` / `#151A21` | raised panels, popovers |
| `bg.inset` | `#0B0E12` / `#0F1318` | avatar tiles, inputs |
| `bg.terminal` | `#07090C` | terminal (all themes) |
| `bg.control` | `#1B2230` | secondary buttons, active nav |
| `border.subtle` | `#1B2028` / `#1E242C` | dividers, card borders |
| `border.control` | `#2C343F` | buttons, inputs |
| `text.primary` | `#E6EAF0` | |
| `text.secondary` | `#C2CAD4` | |
| `text.muted` | `#8B95A3` | 4.5:1 on `bg.app` |
| `text.faint` | `#7D8794` | small meta only (at least 4.5:1) |
| `link` | `#9CC2FF` (hover `#C7DCFF`) | |

### 5.2 Semantic colours
| Role | Fill | Tint bg | Text on tint | Notes |
|---|---|---|---|---|
| **waiting / gate** | `#F5A524` | `#2A2110` (border `#5C4A1E`) | `#F7C46A` | Reserved. Primary action on a waiting item = amber button, text `#1A1204` |
| running | `#5B9DFF` | `#152742` | `#9CC2FF` | |
| success | `#3FB27F` | `#1C3B2C` | `#9BE3BF` | PR open, connection OK, health checks |
| failure | `#F0605D` | `#2A1515` / `#3A1818` (border `#5A2626`) | `#FFB4B2` | failed sessions, sync errors, write-back errors |
| warning | `#EAD776` (text) | `#221F0C` (border `#4D4515`) | `#EAD776` | Plane check only; triangle icon; never amber |
| urgent priority | `#FF8A87` | `#4A1E1E` | `#FF8A87` | |

### 5.3 Project colours (dot plus monospace badge everywhere a ticket appears)
| Label | Dot | Badge bg | Badge text | Stack |
|---|---|---|---|---|
| NHCS_ESS_MSS | `#2DD4BF` | `#123B37` | `#7DEBDB` | React + Vite |
| NHCS_Frontend | `#A78BFA` | `#2A2245` | `#C9B8FF` | Nuxt 2 |
| Athenix_Frontend | `#F472B6` | `#3B1C33` | `#F9A8D4` | Nuxt 3 |
| klip-frontend | `#A3E635` | `#26360F` | `#C6F27A` | React 19 + Vite |
| HCPlus Mobile | `#7DD3FC` | `#14304A` | `#A9E2FD` | Flutter |

### 5.4 Light theme
The terminal stays dark in every theme. Token mapping:

| Dark | Light |
|---|---|
| `bg.app` `#0E1116` | `#F6F5F2` |
| `bg.surface` `#11151B` | `#FFFFFF` |
| `bg.inset` `#0B0E12` | `#FBFAF8` |
| `border.subtle` `#1E242C` | `#E3E1DB` |
| `text.primary` `#E6EAF0` | `#1C1D21` |
| `text.muted` `#8B95A3` | `#5F636B` |
| waiting tint `#2A2110` / `#F7C46A` | `#FEF3C7` / `#92400E` |
| waiting button `#F5A524` | `#D97706` (text `#1A1204`) |
| running tint `#152742` / `#9CC2FF` | `#DBEAFE` / `#1E3A8A` |

### 5.5 Typography
- **Sans:** Inter, at 400, 500, 600 and 700.
- **Mono:** JetBrains Mono, at 400, 500 and 600. Use it for refs, branches, paths, tools, model and skill names, timestamps, keyboard hints and terminal text.

| Style | Size / line height | Weight |
|---|---|---|
| Page headline (Agents) | 26 / 1.2, tracking -0.02em | 600 |
| Detail title | 22 / 1.25 | 600 |
| Header title | 16 | 600 |
| Section title | 15 | 600 |
| Body | 13 to 14 / 1.5 to 1.6 | 400 |
| Small / meta | 11.5 to 12.5 | 400 to 500 |
| Overline | 11, uppercase, tracking 0.06em | 600 |
| Terminal | 13 / 1.6 mono | 400 |

### 5.6 Spacing, radius, elevation
- Spacing is on a 4px base. Common gaps are 6, 8, 10, 12, 14, 16, 18, 24 and 32. Page gutter is 32px, and content max width is 1180px.
- Radius: 4 for badges, 6 for buttons and inputs, 8 to 12 for cards and rows, 14 to 18 for large cards and tiles, and full for chips.
- Elevation: flat. Use borders instead of shadows. The only shadows are on popovers and toasts: `0 16px 40px rgba(0,0,0,.45)`.

### 5.7 Motion
| Name | Spec | Where |
|---|---|---|
| bob | translateY 0 → -6px, 0.7s ease-in-out, infinite | working avatars (hero sizes only) |
| sway | translateY -4px + rotate ±2°, 1.6s | waiting avatars |
| breathe | scale(1.04, .96), 3.4s | idle avatars |
| halo | amber ring 0 → 10px fade, 1.6s | tile of a waiting agent |
| blink | scaleY 1 → .12 at 94%, every 4.2s, staggered per agent | avatar eyes |
| shimmer | 1.4s linear | skeletons |

Respect `prefers-reduced-motion`: turn off bob, sway, breathe and halo, and keep status visible through the badge and colour.

---

## 6. The noble crew (agents)

Five slot agents are named after noble gases. Xenon is the app's namesake and the draft agent. They are drawn in **flat 2D**: solid fills, a hard-edged inset shade bottom-right, a flat highlight top-left, a flat contact-shadow ellipse, and two pill eyes. Faces carry **no expressions**.

| Agent | Id | Slot / key | Role | Main | Light | Deep | Eye | Form |
|---|---|---|---|---|---|---|---|---|
| Helium | `he` | 1 / ⌘1 | coding agent | `#FFA07A` | `#FFD3BF` | `#E0744B` | `#5A1E0C` | small floating orb with 2 electrons on a ring |
| Neon | `ne` | 2 / ⌘2 | coding agent | `#FF5A36` | `#FFB3A1` | `#C93A1B` | `#FFD9CF` | bent neon tube outline with metal electrodes |
| Argon | `ar` | 3 / ⌘3 | coding agent | `#A78BFA` | `#DCD0FF` | `#7C5CE6` | `#24135E` | light bulb with screw base |
| Krypton | `kr` | 4 / ⌘4 | coding agent | `#5EEAD4` | `#BFF8EE` | `#20B39E` | `#073F38` | faceted crystal with sparkle |
| Radon | `rn` | 5 / ⌘5 | coding agent | `#F472B6` | `#FBC6E1` | `#CC3E86` | `#5A0B33` | dense rounded cube, 3 orbiting particles |
| Xenon | `xe` | n/a | draft agent (read-only), app logo | `#60A5FA` | `#BFDBFE` | `#2F78E0` | LED `#BFDBFE` | pod with visor (LED bars), fins, exhaust, "Xe" plate |

### Avatar component
- **API:** `Avatar({ agent: AgentId | 'xe', status: 'working' | 'waiting' | 'idle' | 'static', size: number })`.
- **Construction:** drawn on a 96×96 coordinate space and scaled to `size`. Build it as SVG or as layered DOM. The exact geometry (every shape's position, size, radius and colour) is in `design-reference/Avatar.dc.html`; port it 1:1.
- **Status rendering:**
  - **working:** bob.
  - **waiting:** sway, plus an amber "!" badge, a 28px circle at the top-right with a 3px ring in the tile colour.
  - **idle:** breathe, eyes become flat 9×2.5 lines, and a "z" floats up.
  - **static:** no motion and no badge. Use it in lists, tabs, the logo and settings.
- **Eyes:** pills 7×11 (radius 4) in the agent's eye colour. They blink with a stagger per agent: He 0s, Ne 1.1s, Ar 2.3s, Kr 0.6s, Xe 1.7s, Rn 2.9s. Xenon uses LED bars, 10×4 (10×2 at 60% opacity when idle).

**Sizes in use:**

| Size | Where | Mode |
|---|---|---|
| 96 | Agents tiles | animated |
| 120 | crew sheet | animated |
| 40 to 44 | logo, ticket side cards, settings slots | static |
| 32 | Needs you rows | static, with a request-type badge |
| 24 to 30 | session tabs, session header | static |
| 26 | queue rows | static |

**Assignment rules:**
- Slots are fixed: slot n always runs the same agent.
- When fewer than 5 slots are enabled, slots 1 to n are used.
- A free slot shows its agent idle ("Free, napping").
- Drafts, Needs info comments and Gate 1 prompts are always authored by Xenon.

---

## 7. Component inventory

| Component | Notes |
|---|---|
| **Rail** | See §2. Badge shows the waiting count. |
| **CapacityMeter** | 5 pips (8×16, radius 2), each coloured by its slot's status (amber waiting, blue working, `#262D37` free), plus "3 / 5 running · 0 queued". |
| **SyncButton** | States: idle ("Sync" with S hint), syncing (spinner, "Syncing 7 / 9", disabled), failed (red "Sync failed · 14m stale" next to it). |
| **PlaneCheckPill** | Yellow warning pill in the header with a popover listing issues (S5). Hidden when everything is OK. |
| **NotificationBell / Popover** | Unread dot or count; list items have a kind dot (waiting = diamond); clicking marks an item read. |
| **StatusChip** | §4.2. |
| **MilestoneLabel + Track** | §4.1. |
| **PriorityBars** | 3 bars (3px wide, 7/10/13px tall) filled by level; urgent shows a red "!" square. Always paired with an `aria-label`. |
| **ProjectBadge / ProjectDot** | §5.3. |
| **AgentTile** (Agents) | Key hint and time in stage, a 108px stage with a 96px avatar (amber tint plus halo when waiting), symbol chip, name, one-line status, project dot and ref, mini track, milestone name. Clicking toggles the PeekBar. |
| **PeekBar** | One line of the latest output for the selected agent. For a question it shows quick-reply buttons (y / n). Links to the terminal or review. |
| **NeedsYouRow** | Grid: 40px avatar box (with request-type badge: question / plan / prompt / info) · who + KIND + title + one context line (mono) · project badge + ref · priority · wait age ("waiting"; amber when hours) · action button. |
| **LatestTicketCard** | Project, created time, NEW tag, ref, priority, title, 2-line excerpt (italic "No description in Plane." when empty), state chip, "Draft prompt" for `new`, otherwise "View →". |
| **QueueGroupHeader / QueueRow / Inspector** | See §8.2. |
| **Terminal** | xterm.js (or equivalent), full colour, resizable, monospace 13px, header line with cwd and cols×rows. |
| **SessionTabs** | One tab per running session: avatar (24, static), ref, "Agent · status" label, ⌘n hint. Active tab gets a 2px amber top inset and the app background. |
| **LavishReviewCard** | "Review waiting" amber pill, a **static** thumbnail image, "Open review ↗" (new browser tab). It is never interactive or iframed. |
| **PRCard** | PR icon, "Open" or "Merged" pill, title (link), "→ target · Gitea · n files · +a −b". Empty state: dashed "Pull request appears here once the agent opens one." |
| **WritebackLog** | Rows: ✓ or ✕, summary, time. A failed row is red-tinted with a Retry button. |
| **MilestoneTimeline** | Vertical list, with a timestamp per reached milestone; the current one is amber (gate) or blue. |
| **DraftCard** | Xenon avatar, skill, model, confidence (3 segments plus label), open questions (amber-tinted box), files looked at (mono list). |
| **PromptEditor** | Large mono textarea (min 300px), "Reset to draft", edit summary, char count, autosave indicator. |
| **StickyActionBar** | Primary amber action plus secondary actions with key hints, and a consequence note ("Approving moves the Plane ticket to In Progress and posts a comment."). |
| **BlockBanner** | Amber-tinted, triangle icon, reason title plus explanation. |
| **ConnectionCard** | Service monogram, name, sub, OK/Error pill, key/value rows, an action and "Test". |
| **ProjectsTable + HealthChip** | Columns: label (dot, label, stack), local path, Gitea repo, base, health chips (✓ green, ! yellow, ✕ red), Edit and Remove. |
| **SlotStepper** | −/+ for max concurrent sessions (1 to 5); disabled slots render at 35% opacity. |
| **Toast, Skeleton, ErrorBanner** | See S3, S4 and S8. |

Buttons:
- **Primary-on-waiting:** amber `#F5A524` with text `#1A1204`, weight 700.
- **Secondary:** `#1B2230` background with a `#2C343F` border.
- **Ghost:** transparent, text `#AEB7C2`.
- **Neutral-strong (Restart session):** `#E6EAF0` background with `#0E1116` text.

Heights are 32 to 40px. Every button carries its key hint in a `<kbd>`.

---

## 8. Screens

### 8.1 Agents (home): `/`
Purpose: monitor the five agents and act on whatever needs the developer, without leaving the page.

Layout, inside a centred container of max width 1180:
1. **Header:** "Agents", "Plane · Frontend Work", CapacityMeter, "Synced 2m ago", Sync, Bell.
2. **Agents section:**
   - Headline: "N agents need you" (or "All agents are working"). Subline: "x working · Krypton and Radon napping in free slots".
   - Hint on the right: "⌘1 to ⌘5 open agent · click to peek".
   - A grid of 5 AgentTiles, `repeat(auto-fit, minmax(180px, 1fr))`.
   - PeekBar below the grid when a tile is selected.
3. **Needs you:** title, "n items · oldest waiting 2h", and keyboard hints. A bordered list of NeedsYouRows in default sort order. Actions per row type:
   - question → **Reply** (selects the agent and opens the PeekBar with y/n)
   - plan → **Open review ↗** (amber when the ticket is urgent)
   - Gate 1 → **Review prompt** (`/tickets/:ref`)
   - needs info → **Post comment** (`/tickets/:ref`)
4. **Latest from Plane:** the 4 newest tickets by `createdAt`, plus "Open queue →" and "Plane ↗".

Behaviour:
- **Quick reply** writes the character and a newline to that session's PTY (`y\n` or `n\n`). Then mark the related notification read and update the status optimistically.
- **Draft prompt** on a `new` card starts Xenon on that ticket, and its milestone becomes `drafting`.
- Everything updates live from the event stream (§10).

### 8.2 Queue: `/queue`
- **Header:** "Queue", "Plane · Frontend Work · n open", search ("/" focuses it; it matches ref or title), CapacityMeter, Plane check pill or "Labels OK", synced time, Sync.
- **Filter bar:**
  - "Waiting on me only · n" toggle (amber)
  - project chips, multi-select, each with its dot
  - "Milestone: All" menu
  - hints "j/k move · ↵ open · n next waiting · a approve"
- **Groups:** "Waiting on you", "Running", "Everything else", each with a count. Overline headers in the group's colour.
- **Row grid** (min width 900px, scrolls horizontally on narrow screens):

  | Column | Width | Content |
  |---|---|---|
  | priority | 22px | priority bars |
  | ref | 116px | ref, mono |
  | main | 1fr | project badge, title, then a mono preview line |
  | milestone | 190px | label + track |
  | status | 220px | avatar (26, static) + status chip, or "Queued · position n" |
  | time | 52px | time since last activity, right-aligned |

- **Row link:** Gate 1 → `/tickets/:ref` (Gate 1 variant); Needs info → `/tickets/:ref` (Needs info variant); otherwise → `/sessions/:ref`. The selected row gets a 3px amber left inset.
- **Inspector panel** (340 to 400px, right side): summary of the selected ticket, including the gate callout, the Lavish thumbnail when a review is waiting, "Open review ↗ (o)", "Go to session (↵)", and session, branch, repo, skill and last activity.

### 8.3 Ticket detail, Gate 1: `/tickets/:ref` with `milestone = prompt_ready`
- **Header:** breadcrumb "Queue / REF", key hints, "Open in Plane ↗".
- **Main column:**
  - Ticket header: gate pill, project badge, priority, Plane state, updated time, title, assignee initials.
  - Collapsible description, open by default, rendered from Plane HTML.
  - PromptEditor.
  - StickyActionBar:
    - **Approve and start session (⌘↵)**
    - Redraft (r)
    - Skip (x)
    - consequence note
- **Side column:**
  - DraftCard ("Draft by Xenon").
  - "On approve" card: which agent picks it up, branch name preview, base branch, Plane change ("Todo → In Progress, plus a comment").
  - Milestones card.
- **When all slots are busy**, the primary button label becomes "Approve and queue · position n" (S10).
- **While drafting**, show a skeleton DraftCard and disable Approve (S6).

### 8.4 Ticket detail, Needs info: `/tickets/:ref` with `milestone = needs_info`
- Same shell. The pill reads "Needs info", and every label on the ticket is shown as a badge.
- **BlockBanner copy by reason:**
  - `multiple_labels`: "Blocked: 2 project labels." plus "This ticket is labelled A and B. Each session works in one repo, so split it into one ticket per repo."
  - `no_label`: "Add one of: …" followed by the registered labels.
  - `unclear`: Xenon drafts clarifying questions (steps, expected behaviour, scope).
- **Comment editor:** a sans textarea, "drafted by Xenon · editable", "Reset to draft". Actions:
  - **Post to Plane (⌘↵)**
  - Redraft (r)
  - Skip (x)
  - note: "The ticket stays in Needs info until the next sync finds exactly one label and a description."
- **Side column:** "What Xenon checked" (✓ or ✕ per rule) and a list of the other block reasons.

### 8.5 Session: `/sessions/:ref`
- **Tab strip** (height 44): SessionTabs, plus "Split view ⌘\" on the right.
- **Ticket bar:** agent avatar and name, ref, project badge, title, milestone pill (amber at a gate), session status chip, "last output 4m ago".
- **Terminal:** fills the remaining space, minimum height 760px. It must behave exactly like a terminal: keyboard input passes through and it resizes with the panel.
- **Sidebar** (320 to 380px, top to bottom):
  - LavishReviewCard (only while a review exists)
  - MilestoneTimeline
  - worktree box (branch, repo, base)
  - PRCard
  - WritebackLog
- **Switching tabs** must not lose terminal state. Keep each terminal instance mounted, or reattach and replay its scrollback.
- **Split view (optional):** two terminals side by side, each with a compact header.

### 8.6 Projects & settings: `/settings`
- **Connections:** three ConnectionCards.
  - **Plane:** account, project Frontend Work, reachable latency.
  - **Gitea:** host, token check, scopes.
  - **Claude Code:** CLI found, login state.

  A failing card gets a red border and a fix hint (for example "run claude login").
- **Registered projects (`#projects`):** ProjectsTable with "Add project", Edit and Remove. A yellow Plane check banner sits under the table when a label is missing, with a "Create in Plane ↗" link.
- **Sessions card:** max concurrent sessions stepper (default 5), the crew slot preview, worktree root, branch pattern `xenon/{ref}-{slug}`, default base branch.
- **Appearance & sync card:** theme (Dark / Light / System), auto-sync (off by default; manual S), desktop notification when an agent needs you, shortcut list ("?").
- **Header action:** "Run all checks".

### 8.7 States (artboard 07)
| Id | State | Where | Behaviour |
|---|---|---|---|
| S1 | First run, never synced | Agents, Queue | crew idle; "Your crew is ready", "Sync now (S)" |
| S2 | No open tickets | Agents, Queue | Xenon idle; "Frontend Work is all clear", synced time, "Sync again" |
| S3 | Syncing | header + lists | spinner + "Syncing x / y" + progress line; skeleton rows only on first load; Sync disabled |
| S4 | Sync failed | banner under header | network: "Couldn't reach Plane" + Retry; auth (401): "Plane rejected the token" + Reconnect (→ Settings); old data stays with a "n min stale" label |
| S5 | Plane check warning | header pill + popover, Settings banner | yellow triangle; lists missing labels with fixes |
| S6 | Drafting | Ticket page | skeleton DraftCard, live step list (Read ticket ✓ / Scanning repo ◌ / Write prompt ○), Approve disabled |
| S7 | Session failed | Agents tile, Session, Queue | red "Failed · ended without a PR · exit n", last output visible, **Restart session** (reuses worktree + approved prompt), "Open terminal history" |
| S8 | Plane write-back failed | Session log + toast + notification | non-blocking; auto-retry once, then manual Retry |
| S9 | Reconnecting after reload | Session terminal overlay | "Reconnecting… Restoring terminal history", then "Reattached · n lines restored" for 3s |
| S10 | All slots busy, tickets queued | Header, Queue, Gate 1 | "5 / 5 running · 2 queued"; rows show "Queued · position n"; Approve becomes "Approve and queue · position n" |

---

## 9. Keyboard shortcuts

| Key | Action | Scope |
|---|---|---|
| `S` | Sync | global (outside the terminal) |
| `n` | jump to the next item waiting on you | global |
| `⌘1` to `⌘5` | open the agent / session in slot n | global |
| `/` | focus search | Queue |
| `j` / `k` | move selection | Queue, Needs you |
| `↵` | open selected / act | lists |
| `o` | open Lavish review | Queue inspector, Session |
| `e` | open the ticket in Plane | lists, ticket |
| `a` or `⌘↵` | approve (Gate 1) / post comment (Needs info) | Ticket |
| `r` | redraft | Ticket |
| `x` | skip | Ticket |
| `y` / `n` | quick reply to the selected question | Agents peek |
| `⌘\` | toggle split view | Session |
| `?` | shortcut sheet | global |
| `esc` | back / close popover | global |

**When the terminal has focus, it receives every key.** Only `⌘1` to `⌘5`, `⌘\` and a dedicated escape chord (suggested: `⌘⇧E`, which leaves the terminal) are intercepted.

---

## 10. Backend contract (suggested, adapt freely)

REST:
```
GET  /api/state                       → { tickets, sessions, projects, connections, notifications, capacity, lastSync }
POST /api/sync                        → 202; progress via events
GET  /api/tickets/:ref                → Ticket + Draft + Session summary
PUT  /api/tickets/:ref/prompt         { text }            (autosave)
POST /api/tickets/:ref/approve        → { sessionId } | { queuePosition }
POST /api/tickets/:ref/redraft
POST /api/tickets/:ref/skip
POST /api/tickets/:ref/draft          (start Xenon on a `new` ticket)
POST /api/tickets/:ref/comment        { text }            (post to Plane)
POST /api/sessions/:id/restart
POST /api/sessions/:id/input          { data }            (quick reply, e.g. "y\n")
POST /api/writebacks/:id/retry
GET/PUT /api/settings ; CRUD /api/projects ; POST /api/checks
```
WebSockets:
- `/ws/terminal/:sessionId` carries raw PTY data both ways and `resize { cols, rows }`. On connect, the server replays its scrollback buffer.
- `/ws/events` carries JSON messages:
  - `sync.progress { done, total }`, `sync.finished`, `sync.failed { kind: 'network' | 'auth', message }`
  - `ticket.updated { ticket }`, `draft.progress { ref, step }`, `draft.ready { ref }`
  - `session.status { id, status, currentTool }`, `session.preview { id, line }`, `session.ended { id, exitCode }`
  - `review.opened { sessionId, kind, url, thumbnailUrl }`, `pr.opened { ref, pr }`
  - `writeback { sessionId, item }`, `notification.created { notification }`, `planecheck { issues }`

Throttle `session.preview` to roughly 4 per second per session.

---

## 11. Copy

- Use sentence case everywhere. Refs, branches and tools are always monospace.
- Gate labels are exactly **"Gate 1 · Prompt ready"** and **"Gate 2 · Plan ready"**.
- Agent references are always by name: "Neon has a question", "Krypton picks it up", "Draft by Xenon".
- Approval consequence (always shown next to Approve): "Approving moves the Plane ticket to In Progress and posts a comment."
- Lavish review is always opened in a new tab, labelled "Open review ↗", and shown with "preview only".
- Avoid em-dashes in UI copy. Use a middle dot (·) or a colon.

---

## 12. Accessibility

- Text contrast is at least 4.5:1, including 11px meta text. Muted text on `bg.app` uses `#8B95A3` or lighter.
- Status is never shown by colour alone: there is always a shape and text.
- Use real `<button>`, `<a href>`, `<input>` and `<label>` elements. Icon-only buttons get an `aria-label`. Decorative SVGs get `aria-hidden`. Priority bars get `aria-label="Priority high"`.
- Use visible focus rings (2px `#9CC2FF` outline, offset 2).
- The waiting count and new notifications are announced through an `aria-live="polite"` region.
- Honour `prefers-reduced-motion` (§5.7).
- Layout targets 1280 to 1920px and must stay usable at 1280. Mobile is out of scope.

---

## 13. Out of scope
- Login screens (it runs locally for a single user).
- A chat UI (the session is a real terminal).
- An embedded Lavish editor (thumbnail plus "Open review" only).
- Creating or editing Plane tickets beyond posting comments and state changes.
- Mobile layouts.

---

## 14. Acceptance checklist
- [ ] Every screen in §8 matches its canvas artboard for layout, copy and states.
- [ ] The rail is identical on every screen, the waiting badge updates live, and the Xenon logo is static.
- [ ] Default sort and "waiting on you" logic follow §3. Amber appears only on waiting items and gates.
- [ ] Milestone and session status render as separate elements everywhere a session exists.
- [ ] `Avatar` supports all 6 agents × 4 modes at any size. Lists use `static`. Reduced motion is respected.
- [ ] Quick reply writes to the PTY and the UI updates without a reload.
- [ ] The terminal survives tab switches and browser reloads, with scrollback replayed (S9).
- [ ] States S1 to S10 are implemented and reachable in dev (for example through a mock/fixture toggle).
- [ ] All shortcuts in §9 work and are shown next to their controls. The terminal captures keys when focused.
- [ ] Light theme maps tokens per §5.4, and the terminal stays dark.
- [ ] Contrast and focus rules in §12 pass an automated a11y check.

### Sample data (mirrors the screens; use it as fixtures)
| Ref | Title | Project | Priority | Milestone / session |
|---|---|---|---|---|
| FRONTENDWO-12 | Leave request form allows end date before start date | NHCS_ESS_MSS | high | prompt_ready; Draft: diagnose-bug, sonnet, high, 1 question |
| FRONTENDWO-9 | Add bulk export to candidate list | NHCS_Frontend | medium | planning; Neon (slot 2) waiting_on_you: "Include archived candidates on Select all? (y/n)" |
| FRONTENDWO-15 | Course progress bar stuck at 99% | Athenix_Frontend | urgent | plan_ready; Helium (slot 1); review waiting; write-back "plan ready" comment failed 502 |
| FRONTENDWO-7 | Dark mode for report viewer | klip-frontend | none | shipping; Argon (slot 3) working · Bash: bun test |
| FRONTENDWO-4 | Clock-in button double submits on slow network | HCPlus Mobile | high | pr_open; PR #214 → development |
| FRONTENDWO-18 | [Wishlist] Multi language | NHCS_ESS_MSS | none | needs_info (unclear: title only) |
| FRONTENDWO-20 | Fix approval email + leave balance widget | NHCS_Frontend + NHCS_ESS_MSS | none | needs_info (multiple_labels) |
| FRONTENDWO-2 | Update KLIP footer links | klip-frontend | low | done (PR #198 merged) |
| FRONTENDWO-21 | Attendance summary export | NHCS_ESS_MSS | medium | new |

Slots 4 (Krypton) and 5 (Radon) are free and idle. Krypton is next in line for FRONTENDWO-12.
