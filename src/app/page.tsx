"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Avatar, AGENTS, type AgentId } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Kbd, MILESTONE, PriorityBars, ProjectBadge, ProjectDot, projectOf, PRIORITY_LABEL, toneOf, Track } from "@/components/ui";
import { homeAttention, homeSessionAction, homeSlots, type HomeAction, type HomeRequest } from "@/lib/home";
import { useHomeShortcuts } from "@/components/home/useHomeShortcuts";
import { ago, useXenon } from "@/lib/store";

function ActionLink({ action, className }: { action: HomeAction; className?: string }) {
  return action.external
    ? <a className={className} href={action.href} target="_blank" rel="noreferrer">{action.label} ↗</a>
    : <Link className={className} href={action.href}>{action.label} →</Link>;
}

export default function Agents() {
  const { state, post, loaded, sync, syncing } = useXenon();
  const [sel, setSel] = useState<number | null>(null);
  const requestList = useRef<HTMLUListElement>(null);
  const reg = state.projects.map((p) => p.planeLabel);
  const slots = homeSlots(state);
  const { waiting: attention, requests: needs } = homeAttention(state);
  const waiting = attention.size;
  const working = slots.filter((s) => s.session?.status === "working").length;
  const napping = slots.filter((s) => s.enabled && !s.session).map((s) => AGENTS[s.agent].name);
  const oldest = needs.map((r) => Date.parse(r.waitingSince)).filter(Boolean).sort((a, b) => a - b)[0];
  const latest = [...state.tickets].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 4);
  const peek = sel ? slots[sel - 1] : null;
  const empty = loaded && !state.tickets.length && !state.sessions.length;
  useHomeShortcuts({ select: (slot) => { if (slots[slot - 1]?.enabled) setSel(slot); }, sessionRef: peek?.session?.ticketRef,
    syncing: syncing || !!state.syncing, sync, advance: () => {
      const links = Array.from(requestList.current?.querySelectorAll("a") ?? []);
      const active = links.findIndex((el) => el === document.activeElement);
      links[(active + 1) % links.length]?.focus();
    } });

  const needsRow = ({ ticket: t, session: sess, kind, waitingSince, action }: HomeRequest) => {
    const slot = slots.find((s) => s.session?.id === sess?.id && sess);
    const agent: AgentId = slot?.agent ?? "xe";
    const context = kind === "Needs info" ? "Xenon drafted a comment for Plane" : kind === "Gate 1" ? "Draft by Xenon" : sess?.lastOutputLine || sess?.currentTool || "";
    return (
      <li key={t.ref} className="needrow">
        <span className="avbox"><Avatar agent={agent} size={32} /></span>
        <span className="needmain">
          <span><b>{agent === "xe" ? "Xenon" : AGENTS[agent].name}</b> <span className="kind">{kind}</span> {t.title}</span>
          {context && <span className="mono muted ellipsis">{context}</span>}
        </span>
        <span className="needmeta"><ProjectBadge label={projectOf(t, reg)} /><span className="mono muted">{t.ref}</span></span>
        <span className="prio-cell"><PriorityBars p={t.priority} /></span>
        <span className="muted">{ago(waitingSince)} waiting</span>
        <ActionLink action={action} className="btn amber" />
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
              <span className="muted">⌘1 to ⌘5 select agent · click to peek</span>
            </div>
            <div className="tiles">
              {slots.map(({ slot, agent, session, ticket, enabled }) => {
                const st = session && attention.has(session.id) ? "waiting" : session?.status === "working" ? "working" : "idle";
                const project = ticket && projectOf(ticket, reg);
                return (
                  <button type="button" key={slot} className={`tile${st === "waiting" ? " waiting" : ""}${sel === slot ? " sel" : ""}`} disabled={!enabled}
                    style={enabled ? undefined : { opacity: 0.35 }} aria-pressed={sel === slot} onClick={() => setSel(sel === slot ? null : slot)}>
                    <span className="tilehead mono muted"><span>⌘{slot}</span><span>{session ? ago(session.startedAt) : ""}</span></span>
                    <span className="stage"><Avatar agent={agent} status={enabled ? st : "static"} size={96} /></span>
                    <span><b>{AGENTS[agent].name}</b> <span className="sym mono">{AGENTS[agent].sym}</span></span>
                    <span className="muted ellipsis">{session ? (st === "waiting" ? "Needs you" : st === "working" ? session.currentTool ?? "Working" : "Idle") : enabled ? "Free, napping" : "Disabled"}</span>
                    {ticket ? <span className="mono muted ellipsis">{project && <ProjectDot label={project} />} {ticket.ref}</span> : <span className="mono muted">{enabled ? "no ticket" : ""}</span>}
                    {ticket && <><Track step={MILESTONE[ticket.milestone].step} tone={toneOf(ticket)} /><span className="muted">{MILESTONE[ticket.milestone].label}</span></>}
                  </button>
                );
              })}
            </div>
            {peek && (
              <div className="peek" role="region" aria-label={`${AGENTS[peek.agent].name} latest output`}>
                <span className="mono ellipsis">{peek.session ? peek.session.lastOutputLine || peek.session.currentTool || "No output yet." : `Free slot. ${AGENTS[peek.agent].name} picks up the next approved ticket.`}</span>
                <span className="peekactions">
                  {peek.session ? <ActionLink action={homeSessionAction(peek.session, peek.ticket)} /> : <Link href="/queue">Open queue →</Link>}
                </span>
              </div>
            )}
          </section>
        )}

        {needs.length > 0 && (
          <section aria-label="Needs you">
            <div className="rowhead"><h2>Needs you</h2><span className="muted">{needs.length} {needs.length === 1 ? "item" : "items"}{oldest ? ` · oldest waiting ${ago(new Date(oldest).toISOString())}` : ""}</span></div>
            <ul ref={requestList} className="needlist">{needs.map(needsRow)}</ul>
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
