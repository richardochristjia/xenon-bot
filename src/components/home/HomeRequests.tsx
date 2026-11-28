import type { Ref } from "react";
import { AGENTS, Avatar } from "@/components/Avatar";
import { PriorityBars, PRIORITY_LABEL, ProjectBadge, projectOf } from "@/components/ui";
import type { HomeRequest } from "@/lib/home";
import { ago, agentOf } from "@/lib/store";
import { HomeActionLink } from "./HomeActionLink";
import { HomeIcon, type HomeIconName } from "./HomeIcon";

const icons: Record<HomeRequest["kind"], HomeIconName> = { "Gate 1": "pencil", "Gate 2": "plan", "Needs info": "alert", "Session wait": "terminal" };

export function HomeRequests({ requests, projects, listRef, full }: {
  requests: HomeRequest[]; projects: string[]; listRef: Ref<HTMLUListElement>; full: boolean;
}) {
  const oldest = Math.min(...requests.map(({ waitingSince }) => Date.parse(waitingSince)).filter(Number.isFinite));
  return <section className="home-requests" aria-labelledby="home-requests-title">
    <header className="home-section-heading">
      <i className="diamond" aria-hidden="true" /><h2 id="home-requests-title">Needs you</h2>
      <span className="muted">{requests.length} {requests.length === 1 ? "item" : "items"}{Number.isFinite(oldest) ? ` · oldest waiting ${ago(new Date(oldest).toISOString())}` : ""}</span>
    </header>
    {requests.length ? <ul ref={listRef} className="home-request-list">
      {requests.map(({ ticket, session, kind, action, waitingSince }) => {
        const agent = session ? agentOf(session) : "xe", age = ago(waitingSince);
        const strong = kind === "Gate 2" && ticket.priority === "urgent";
        const context = kind === "Gate 1" ? (full && !ticket.queuePosition ? "Review first. If approved while slots are full, this ticket queues." : "Prompt drafted by Xenon.")
          : kind === "Needs info" ? ticket.draftComment || "Xenon drafted a comment for Plane."
            : session?.lastOutputLine || session?.currentTool;
        return <li className={`home-request${strong ? " urgent" : ""}`} key={ticket.ref}>
          <div className="home-request-head">
            <span className="avbox" aria-hidden="true"><Avatar agent={agent} size={32} /></span>
            <div className="home-request-meta"><div><b>{AGENTS[agent].name}</b> <span className="home-kind"><HomeIcon name={icons[kind]} /> {kind}</span></div>
              <span className="mono muted">{ticket.ref}</span></div>
            {age && <time dateTime={waitingSince} className={`home-age${/[hd]$/.test(age) ? " aged" : ""}`}><HomeIcon name="clock" size={12} /> <span className="mono">{age}</span> waiting</time>}
          </div>
          <div><h3>{ticket.title}</h3>{context && <p className="home-context mono muted">{context}</p>}</div>
          <div className="home-request-foot">
            <ProjectBadge label={projectOf(ticket, projects)} />
            <span className="home-priority muted"><PriorityBars p={ticket.priority} />{PRIORITY_LABEL[ticket.priority]}</span>
            <HomeActionLink action={action} className={`btn home-request-action${strong ? " amber" : ""}`} />
          </div>
        </li>;
      })}
    </ul> : <p className="home-empty muted"><HomeIcon name="check" /> Nothing needs you right now.</p>}
  </section>;
}
