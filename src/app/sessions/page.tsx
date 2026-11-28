"use client";
import Link from "next/link";
import { Avatar, AGENTS, type AgentId } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Skeleton } from "@/components/parts";
import { ProjectBadge, projectOf, StatusChip } from "@/components/ui";
import { ago, AGENT_BY_SLOT, ticketOf, useXenon, type Session } from "@/lib/store";

const LIVE = ["working", "waiting_on_you", "idle"];
const agentOf = (s: Session): AgentId => AGENT_BY_SLOT[s.slot - 1] ?? "he";

export default function Sessions() {
  const { state, loaded, error, refresh } = useXenon();
  // sessions arrive newest first, so the first row per ticket is the newest
  const byRef = new Map<string, Session>();
  for (const s of state.sessions) if (!byRef.has(s.ticketRef)) byRef.set(s.ticketRef, s);
  const rows = [...byRef.values()].sort((a, b) => Number(!LIVE.includes(a.status)) - Number(!LIVE.includes(b.status)));
  const live = rows.filter((s) => LIVE.includes(s.status)).length, labels = state.projects.map((p) => p.planeLabel);
  return (
    <>
      <PageHeader title="Sessions" sub={`${live} running · ${rows.length - live} ended`} />
      <main className="page">
        {!loaded && <div aria-busy="true" style={{ display: "grid", gap: 12 }}><Skeleton h={48} /><Skeleton h={48} /><Skeleton h={48} /></div>}
        {loaded && !rows.length && error && (
          <section className="empty">
            <h2>Sessions didn&apos;t load</h2>
            <button type="button" className="btn" onClick={() => void refresh()}>Retry</button>
          </section>
        )}
        {loaded && !rows.length && !error && (
          <section className="empty">
            <Avatar agent="xe" status="idle" size={96} />
            <h2>No sessions yet</h2>
            <span className="muted">Approve a ticket&apos;s prompt and an agent starts work here.</span>
            <Link href="/queue">Open queue →</Link>
          </section>
        )}
        {!!rows.length && (
          <ul className="needlist">
            {rows.map((s) => {
              const t = ticketOf(state, s.ticketRef), a = agentOf(s);
              return (
                <li key={s.id}>
                  <Link href={`/sessions/${s.ticketRef}`} className="needrow" style={{ gridTemplateColumns: "32px minmax(0,1fr) auto auto 80px" }}>
                    <Avatar agent={a} size={32} />
                    <span className="needmain"><b>{AGENTS[a].name}</b><span className="ellipsis"><span className="mono">{s.ticketRef}</span>{t && ` ${t.title}`}</span></span>
                    {t ? <ProjectBadge label={projectOf(t, labels)} /> : <span />}
                    <StatusChip s={s} />
                    <span className="muted">{ago(s.endedAt ?? s.startedAt)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
