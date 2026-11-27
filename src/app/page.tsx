"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, AGENTS, type AgentId } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Kbd, MILESTONE, PriorityBars, ProjectBadge, ProjectDot, projectOf, PRIORITY_LABEL, toneOf, Track } from "@/components/ui";
import { ago, AGENT_BY_SLOT, liveSession, ticketOf, useXenon, type Ticket } from "@/lib/store";

const MAX_SLOTS = 5;

export default function Agents() {
  const { state, post, loaded, sync } = useXenon();
  const [sel, setSel] = useState<number | null>(null);
  const reg = state.projects.map((p) => p.planeLabel);
  const slots = Array.from({ length: MAX_SLOTS }, (_, i) => {
    const slot = i + 1, session = liveSession(state, slot);
    return { slot, agent: AGENT_BY_SLOT[i] as AgentId, session, ticket: session && ticketOf(state, session.ticketRef), enabled: slot <= state.capacity.max };
  });
  const waiting = slots.filter((s) => s.session?.status === "waiting_on_you").length;
  const working = slots.filter((s) => s.session?.status === "working").length;
  const napping = slots.filter((s) => s.enabled && !s.session).map((s) => AGENTS[s.agent].name);
  const needs = state.tickets.filter((t) => t.waitingOnYou);
  const oldest = needs.map((t) => Date.parse(t.waitingSince ?? t.updatedAt)).filter(Boolean).sort((a, b) => a - b)[0];
  const latest = [...state.tickets].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 4);
  const peek = sel ? slots[sel - 1] : null;
  const empty = loaded && !state.tickets.length && !state.sessions.length;

  // y / n answer the selected waiting agent's question
  const replySid = peek?.session?.status === "waiting_on_you" ? peek.session.id : null;
  useEffect(() => {
    if (!replySid) return;
    const k = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input,textarea,select")) return;
      if (e.key === "y" || e.key === "n") void post(`/api/sessions/${replySid}/input`, { data: `${e.key}\n` });
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [replySid, post]);

  const needsRow = (t: Ticket) => {
    const sess = state.sessions.find((s) => s.id === t.sessionId);
    const slot = sess ? slots.find((s) => s.session?.id === sess.id) : undefined;
    const gate = t.milestone === "prompt_ready" || t.milestone === "needs_info";
    const plan = !gate && (t.milestone === "plan_ready" || !!t.review);
    const kind = t.milestone === "prompt_ready" ? "Gate 1" : t.milestone === "needs_info" ? "Needs info" : plan ? "Gate 2" : "Question";
    const agent: AgentId = gate || !slot ? "xe" : slot.agent;
    const context = gate ? (t.milestone === "needs_info" ? "Xenon drafted a comment for Plane" : "Draft by Xenon") : sess?.lastOutputLine || sess?.currentTool || "";
    const action = t.milestone === "prompt_ready" ? <Link className="btn amber" href={`/tickets/${t.ref}`}>Review prompt</Link>
      : t.milestone === "needs_info" ? <Link className="btn amber" href={`/tickets/${t.ref}`}>Post comment</Link>
      : plan ? (t.review?.url ? <a className="btn amber" href={t.review.url} target="_blank" rel="noreferrer">Open review ↗</a> : <Link className="btn amber" href={`/sessions/${t.ref}`}>Open session</Link>)
      : <button type="button" className="btn amber" onClick={() => slot && setSel(slot.slot)}>Reply</button>;
    return (
      <li key={t.ref} className="needrow">
        <span className="avbox"><Avatar agent={agent} size={32} /></span>
        <span className="needmain">
          <span><b>{agent === "xe" ? "Xenon" : AGENTS[agent].name}</b> <span className="kind">{kind}</span> {t.title}</span>
          {context && <span className="mono muted ellipsis">{context}</span>}
        </span>
        <span className="needmeta"><ProjectBadge label={projectOf(t, reg)} /><span className="mono muted">{t.ref}</span></span>
        <span className="prio-cell"><PriorityBars p={t.priority} /></span>
        <span className="muted">{ago(t.waitingSince ?? t.updatedAt)} waiting</span>
        {action}
      </li>
    );
  };

  return (
    <>
      <PageHeader title="Agents" sub="Plane · Frontend Work" />
      <main className="page">
        {empty ? (
          <section className="empty">
            <Avatar agent="xe" status="idle" size={96} />
            <h2>{state.lastSync ? "Frontend Work is all clear" : "Your crew is ready"}</h2>
            <p className="muted">{state.lastSync ? `No open tickets in Plane · synced ${ago(state.lastSync)} ago` : "Sync Frontend Work to pull open tickets."}</p>
            <button type="button" className="btn" onClick={() => void sync()}>{state.lastSync ? "Sync again" : "Sync now"} <Kbd>S</Kbd></button>
          </section>
        ) : (
          <section aria-label="Agents">
            <div className="rowhead">
              <div>
                <h2 className="headline">{waiting ? `${waiting} ${waiting === 1 ? "agent needs" : "agents need"} you` : "All agents are working"}</h2>
                <div className="muted">{working} working{napping.length ? ` · ${napping.join(" and ")} napping in free slots` : ""}</div>
              </div>
              <span className="muted">⌘1 to ⌘5 open agent · click to peek</span>
            </div>
            <div className="tiles">
              {slots.map(({ slot, agent, session, ticket, enabled }) => {
                const st = session?.status === "waiting_on_you" ? "waiting" : session?.status === "working" ? "working" : "idle";
                const project = ticket && projectOf(ticket, reg);
                return (
                  <button type="button" key={slot} className={`tile${st === "waiting" ? " waiting" : ""}${sel === slot ? " sel" : ""}`} disabled={!enabled}
                    style={enabled ? undefined : { opacity: 0.35 }} aria-pressed={sel === slot} onClick={() => setSel(sel === slot ? null : slot)}>
                    <span className="tilehead mono muted"><span>⌘{slot}</span><span>{session ? ago(session.startedAt) : ""}</span></span>
                    <span className="stage"><Avatar agent={agent} status={enabled ? st : "static"} size={96} /></span>
                    <span><b>{AGENTS[agent].name}</b> <span className="sym mono">{AGENTS[agent].sym}</span></span>
                    <span className="muted ellipsis">{session ? (st === "waiting" ? "Needs your reply" : st === "working" ? session.currentTool ?? "Working" : "Idle") : enabled ? "Free, napping" : "Disabled"}</span>
                    {ticket ? <span className="mono muted ellipsis">{project && <ProjectDot label={project} />} {ticket.ref}</span> : <span className="mono muted">{enabled ? "no ticket" : ""}</span>}
                    {ticket && <><Track step={MILESTONE[ticket.milestone].step} tone={toneOf(ticket)} /><span className="muted">{MILESTONE[ticket.milestone].label}</span></>}
                  </button>
                );
              })}
            </div>
            {peek && (
              <div className="peek" data-reply={replySid ? "" : undefined} role="region" aria-label={`${AGENTS[peek.agent].name} latest output`}>
                <span className="mono ellipsis">{peek.session ? peek.session.lastOutputLine || peek.session.currentTool || "No output yet." : `Free slot. ${AGENTS[peek.agent].name} picks up the next approved ticket.`}</span>
                <span className="peekactions">
                  {peek.session?.status === "waiting_on_you" && <>
                    <button type="button" className="btn" onClick={() => void post(`/api/sessions/${peek.session!.id}/input`, { data: "y\n" })}>y</button>
                    <button type="button" className="btn" onClick={() => void post(`/api/sessions/${peek.session!.id}/input`, { data: "n\n" })}>n</button></>}
                  {peek.session ? <Link href={`/sessions/${peek.session.ticketRef}`}>Open terminal →</Link> : <Link href="/queue">Open queue →</Link>}
                </span>
              </div>
            )}
          </section>
        )}

        {needs.length > 0 && (
          <section aria-label="Needs you">
            <div className="rowhead"><h2>Needs you</h2><span className="muted">{needs.length} {needs.length === 1 ? "item" : "items"}{oldest ? ` · oldest waiting ${ago(new Date(oldest).toISOString())}` : ""}</span></div>
            <ul className="needlist">{needs.map(needsRow)}</ul>
          </section>
        )}

        {latest.length > 0 && (
          <section aria-label="Latest from Plane">
            <div className="rowhead"><h2>Latest from Plane</h2><span className="muted">newest first · Frontend Work</span><span style={{ flex: 1 }} /><Link href="/queue">Open queue →</Link></div>
            <div className="cards">
              {latest.map((t) => (
                <article key={t.ref} className="card">
                  <div className="cardrow"><ProjectBadge label={projectOf(t, reg)} /><span style={{ flex: 1 }} />{t.milestone === "new" && <span className="newtag">NEW</span>}<span className="muted">{ago(t.updatedAt)}</span></div>
                  <div className="cardrow"><span className="mono muted">{t.ref}</span><PriorityBars p={t.priority} /><span className="muted">{PRIORITY_LABEL[t.priority]}</span></div>
                  <h3>{t.title}</h3>
                  <div className="cardrow foot">
                    <span className={`mlabel ${toneOf(t)}`}>{t.planeState ?? MILESTONE[t.milestone].label}</span><span style={{ flex: 1 }} />
                    {t.milestone === "new" ? <button type="button" className="btn small" onClick={() => void post(`/api/tickets/${t.ref}/draft`)}>Draft prompt</button> : <Link href={`/tickets/${t.ref}`}>View →</Link>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
