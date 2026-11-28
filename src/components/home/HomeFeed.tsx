import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { MILESTONE, PriorityBars, PRIORITY_LABEL, ProjectDot, projectOf } from "@/components/ui";
import { homeFeed, type HomeRequest } from "@/lib/home";
import { ago, agentOf, LIVE, type XState } from "@/lib/store";
import { HomeActionLink } from "./HomeActionLink";
import { HomeIcon, type HomeIconName } from "./HomeIcon";

const filters = [["All", "list"], ["Needs you", "diamond"], ["With agents", "crew"], ["New", "plus"]] as const;
const milestoneIcons: Record<keyof typeof MILESTONE, HomeIconName> = {
  new: "plus", drafting: "pencil", needs_info: "alert", prompt_ready: "pencil", planning: "terminal", plan_ready: "plan",
  shipping: "rocket", pr_open: "pull", done: "check", failed: "alert",
};

export function HomeFeed({ state, requests, syncing, sync, draft }: {
  state: XState; requests: HomeRequest[]; syncing: boolean; sync(): Promise<void>; draft(ref: string): Promise<void>;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number][0]>("All");
  const [drafting, setDrafting] = useState<ReadonlySet<string>>(new Set());
  const tickets = homeFeed(state.tickets), projects = state.projects.map((p) => p.planeLabel);
  const live = new Map(state.sessions.filter((s) => LIVE.includes(s.status)).map((s) => [s.ticketRef, s]));
  const actionable = new Set(requests.map(({ ticket }) => ticket.ref));
  const rows = {
    All: tickets, "Needs you": tickets.filter((t) => actionable.has(t.ref)),
    "With agents": tickets.filter((t) => live.has(t.ref)), New: tickets.filter((t) => t.milestone === "new"),
  }[filter];
  const counts = { All: tickets.length, "Needs you": requests.length, "With agents": tickets.filter((t) => live.has(t.ref)).length,
    New: tickets.filter((t) => t.milestone === "new").length };
  const startDraft = async (ref: string) => {
    setDrafting((refs) => new Set(refs).add(ref));
    try { await draft(ref); }
    finally { setDrafting((refs) => new Set([...refs].filter((r) => r !== ref))); }
  };
  return <section className="home-feed" aria-labelledby="home-feed-title" aria-busy={syncing}>
    <header className="home-section-heading">
      <HomeIcon name="list" size={16} /><h2 id="home-feed-title">Plane tickets</h2>
      <span className="muted">{tickets.length} open · newest first</span>
      <Link href="/queue" className="home-queue-link">Open queue <HomeIcon name="arrow" /></Link>
    </header>
    <div className="home-filters" role="group" aria-label="Filter Plane tickets">
      {filters.map(([label, icon]) => <button type="button" key={label} aria-pressed={filter === label}
        className="home-filter" onClick={() => setFilter(label)}><HomeIcon name={icon} /> {label} <span>{counts[label]}</span></button>)}
    </div>
    {tickets.some((t) => !t.createdAt) && <p className="home-date-notice muted"><HomeIcon name="clock" /> Some creation dates are unavailable. If needed, upgrade Plane CLI, then sync again.</p>}
    {!rows.length ? <div className="home-empty muted">
      {!tickets.length ? syncing ? "Pulling open tickets from Plane…" : state.lastSync ? "Frontend Work is all clear." : <>
        <span>Sync Frontend Work to pull open tickets.</span>
        <button type="button" className="btn" onClick={() => void sync()}>Sync now</button>
      </> : "No tickets match this filter."}
    </div> : <ul className="home-ticket-list">
      {rows.map((ticket) => {
        const { ref, milestone } = ticket, session = live.get(ref);
        const project = projectOf(ticket, projects), detail = `/tickets/${encodeURIComponent(ref)}`;
        const needs = actionable.has(ref), waiting = needs && (milestone === "planning" || milestone === "shipping");
        const milestoneLabel = milestone === "pr_open" && ticket.pr ? `PR #${ticket.pr.number} open`
          : milestone === "planning" && waiting ? "Planning · waiting" : MILESTONE[milestone].label;
        const toSession = ticket.sessionId && !["new", "drafting", "prompt_ready", "needs_info"].includes(milestone);
        return <li key={ref} className={`home-ticket${ticket.seen === false ? " unseen" : ""}`} data-ticket-ref={ref}>
          <div className="home-ticket-body">
            <div className="home-ticket-meta muted"><ProjectDot label={project} /><b className="mono">{ref}</b><span>{project ?? "No project label"}</span>
              {ticket.seen === false && <span className="newtag" aria-label="Unseen ticket">NEW</span>}
              {ticket.createdAt ? <time dateTime={ticket.createdAt} title={ticket.createdAt}><HomeIcon name="clock" size={12} /> {ago(ticket.createdAt)} ago</time> : <span>Creation date unavailable</span>}
            </div>
            <h3><Link href={detail}>{ticket.title}</Link></h3>
            <p className="home-excerpt muted">{ticket.excerpt || <i>No description in Plane.</i>}</p>
          </div>
          <div className="home-ticket-side">
            <div className="home-ticket-stage">{(session || ["drafting", "needs_info", "prompt_ready"].includes(milestone)) &&
              <Avatar agent={session ? agentOf(session) : "xe"} size={22} />}
              <span className={`home-state ${waiting ? "waiting" : MILESTONE[milestone].tone}`}><HomeIcon name={waiting ? "diamond" : milestoneIcons[milestone]} />{milestoneLabel}</span>
            </div>
            <span className="home-priority muted"><PriorityBars p={ticket.priority} />{PRIORITY_LABEL[ticket.priority]}</span>
            {milestone === "new" ? <button type="button" className="btn" disabled={!!state.connections.planeBlocked || drafting.has(ref)}
              onClick={() => void startDraft(ref)}><HomeIcon name="pencil" />{drafting.has(ref) ? "Starting…" : "Draft prompt"}</button> :
              <HomeActionLink action={{ href: toSession ? `/sessions/${encodeURIComponent(ref)}` : detail, label: needs ? "Open" : "View" }} />}
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
