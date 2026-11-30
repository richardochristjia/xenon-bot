"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar, AGENTS } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Kbd, MILESTONE, MilestoneLabel, PriorityBars, ProjectBadge, ProjectDot, projectOf, StatusChip, toneOf, Track } from "@/components/ui";
import type { Milestone } from "@/lib/domain";
import { ago, AGENT_BY_SLOT, useViewer, useXenon, type Ticket } from "@/lib/store";

const href = (t: Ticket) => (t.closed || t.milestone === "prompt_ready" || t.milestone === "needs_info" || !t.sessionId ? `/tickets/${t.ref}` : `/sessions/${t.ref}`);

export default function Queue() {
  const { state, sync, loaded } = useXenon(), viewer = useViewer(), router = useRouter();
  const [waitOnly, setWaitOnly] = useState(false), [projects, setProjects] = useState<string[]>([]);
  const [ms, setMs] = useState<"all" | Milestone>("all"), [q, setQ] = useState(""), [sel, setSel] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const reg = state.projects.map((p) => p.planeLabel).join("|");

  const match = (t: Ticket) => {
    if (projects.length && !projects.includes(projectOf(t, reg.split("|")) ?? "")) return false;
    if (ms !== "all" && t.milestone !== ms) return false;
    const s = q.trim().toLowerCase();
    return !s || t.ref.toLowerCase().includes(s) || t.title.toLowerCase().includes(s);
  };
  const rows = useMemo(() => state.tickets.filter((t) => (!waitOnly || t.waitingOnYou) && match(t)), [state.tickets, waitOnly, projects, ms, q, reg]); // eslint-disable-line react-hooks/exhaustive-deps
  // no closed ticket is waiting on you, so that filter hides them
  const closedRows = useMemo(() => (waitOnly ? [] : state.closedTickets.filter(match)), [state.closedTickets, waitOnly, projects, ms, q, reg]); // eslint-disable-line react-hooks/exhaustive-deps
  const regList = reg.split("|");

  // state.tickets is already in default sort order, so groups just partition it
  const wait = rows.filter((t) => t.waitingOnYou);
  const run = rows.filter((t) => !t.waitingOnYou && t.session && t.session.status !== "ended");
  const groups = [
    { id: "wait", title: "Waiting on you", tone: "waiting", items: wait },
    { id: "run", title: "Running", tone: "running", items: run },
    { id: "rest", title: "Everything else", tone: "neutral", items: rows.filter((t) => !wait.includes(t) && !run.includes(t)) },
    { id: "closed", title: "Closed", tone: "neutral", items: closedRows },
  ];
  const flat = groups.flatMap((g) => g.items);
  const cur = flat.find((t) => t.ref === sel) ?? flat[0];
  const waitingN = state.tickets.filter((t) => t.waitingOnYou).length;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === "/" && tag !== "INPUT") { e.preventDefault(); search.current?.focus(); return; }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey) return;
      const i = cur ? flat.indexOf(cur) : -1;
      if (e.key === "j") setSel(flat[Math.min(flat.length - 1, i + 1)]?.ref ?? null);
      else if (e.key === "k") setSel(flat[Math.max(0, i - 1)]?.ref ?? null);
      else if (e.key === "Enter" && cur && tag !== "A" && tag !== "BUTTON") router.push(href(cur));
      else if (e.key === "o" && cur?.review?.url) window.open(cur.review.url, "_blank", "noopener");
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  });

  const labelsOk = !state.connections.planeCheck?.missingLabels.length;
  const session = cur?.sessionId ? state.sessions.find((s) => s.id === cur.sessionId) : undefined;
  const agent = session ? AGENT_BY_SLOT[session.slot - 1] : undefined;

  return (
    <>
      <PageHeader title="Queue" sub={`Plane · Frontend Work · ${state.tickets.length} open · ${state.closedTickets.length} closed`}>
        <input ref={search} className="search" type="search" placeholder="Search ref or title ( / )" aria-label="Search tickets" value={q} onChange={(e) => setQ(e.target.value)} />
        {labelsOk && <span className="muted">Labels OK</span>}
      </PageHeader>
      <div className="filters">
        <button type="button" className={`fchip amber${waitOnly ? " on" : ""}`} aria-pressed={waitOnly} onClick={() => setWaitOnly(!waitOnly)}>Waiting on me only · {waitingN}</button>
        {state.projects.map((p) => {
          const on = projects.includes(p.planeLabel);
          return <button type="button" key={p.planeLabel} className={`fchip${on ? " on" : ""}`} aria-pressed={on}
            onClick={() => setProjects(on ? projects.filter((x) => x !== p.planeLabel) : [...projects, p.planeLabel])}><ProjectDot label={p.planeLabel} />{p.planeLabel}</button>;
        })}
        <label className="muted">Milestone:{" "}
          <select value={ms} onChange={(e) => setMs(e.target.value as typeof ms)}>
            <option value="all">All</option>
            {(Object.keys(MILESTONE) as Milestone[]).map((m) => <option key={m} value={m}>{MILESTONE[m].label}</option>)}
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <span className="muted"><Kbd>j</Kbd><Kbd>k</Kbd> move · <Kbd>↵</Kbd> open · <Kbd>n</Kbd> next waiting · <Kbd>a</Kbd> approve</span>
      </div>
      <div className="queuewrap">
        <main className="queue">
          {loaded && !state.tickets.length && (
            <section className="empty">
              <Avatar agent="xe" status="idle" size={96} />
              <h2>{state.lastSync ? "Frontend Work is all clear" : "Your crew is ready"}</h2>
              {!viewer && <button type="button" className="btn" onClick={() => void sync()}>{state.lastSync ? "Sync again" : "Sync now"} <Kbd>S</Kbd></button>}
            </section>
          )}
          {groups.filter((g) => g.items.length).map((g) => (
            <section key={g.id} aria-label={g.title}>
              <h2 className={`overline ${g.tone}`}>{g.title} · {g.items.length}</h2>
              <ul className="qlist">
                {g.items.map((t) => {
                  const s = t.sessionId ? state.sessions.find((x) => x.id === t.sessionId) : undefined;
                  return (
                    <li key={t.ref} className={`qrow${cur?.ref === t.ref ? " sel" : ""}${t.milestone === "done" || t.closed ? " dim" : ""}`} onClick={() => setSel(t.ref)}>
                      <PriorityBars p={t.priority} />
                      <span className="mono muted">{t.ref}</span>
                      <span className="qmain">
                        <span className="qtitle"><ProjectBadge label={projectOf(t, regList)} /><Link href={href(t)} className="ellipsis">{t.title}</Link></span>
                        <span className="mono muted ellipsis">{s?.lastOutputLine || s?.currentTool || t.planeState || ""}</span>
                      </span>
                      <span className="qms">{t.closed ? <span className="chip">{t.closed}</span> : <><MilestoneLabel t={t} /><Track step={MILESTONE[t.milestone].step} tone={toneOf(t)} /></>}</span>
                      <span className="qstatus">
                        {t.queuePosition ? <span className="muted">Queued · position {t.queuePosition}</span>
                          : s ? <><Avatar agent={AGENT_BY_SLOT[s.slot - 1]} size={26} /><StatusChip s={s} /></>
                          : t.milestone === "prompt_ready" || t.milestone === "needs_info" ? <><Avatar agent="xe" size={26} /><span className="muted">Xenon</span></> : null}
                      </span>
                      <span className="muted time">{ago(t.updatedAt)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {(state.tickets.length > 0 || state.closedTickets.length > 0) && !flat.length && <p className="muted pad">No tickets match these filters.</p>}
        </main>
        <aside className="inspector" aria-label="Ticket inspector">
          {cur ? (
            <>
              <div className="cardrow"><span className="mono muted">{cur.ref}</span><PriorityBars p={cur.priority} /><ProjectBadge label={projectOf(cur, regList)} /></div>
              <h2>{cur.title}</h2>
              <MilestoneLabel t={cur} />
              {cur.waitingOnYou && <div className="callout">{cur.milestone === "prompt_ready" ? "Gate 1 · Review the drafted prompt before the agent starts." : cur.milestone === "plan_ready" ? "Gate 2 · Review the plan before the agent builds." : cur.milestone === "needs_info" ? "Needs info · Xenon drafted a comment for Plane." : `${agent ? AGENTS[agent].name : "The agent"} is waiting on you.`}</div>}
              {cur.review && <a className="btn amber" href={cur.review.url} target="_blank" rel="noreferrer">Open review ↗ <Kbd>o</Kbd></a>}
              <Link className="btn" href={href(cur)}>{cur.sessionId ? "Go to session" : "Open ticket"} <Kbd>↵</Kbd></Link>
              <dl>
                <dt>Session</dt><dd>{session ? `${agent ? AGENTS[agent].name : ""} · slot ${session.slot} · ${session.status.replace(/_/g, " ")}` : "none"}</dd>
                <dt>Repo</dt><dd className="mono">{projectOf(cur, regList) ?? "none"}</dd>
                <dt>Plane state</dt><dd>{cur.planeState ?? "n/a"}</dd>
                {cur.pr && <><dt>PR</dt><dd><a href={cur.pr.url} target="_blank" rel="noreferrer">#{cur.pr.number} → {cur.pr.target}</a>{cur.wrongBase ? " · wrong base" : ""}</dd></>}
                <dt>Last activity</dt><dd>{ago(cur.updatedAt)} ago</dd>
              </dl>
            </>
          ) : <p className="muted pad">Select a ticket.</p>}
        </aside>
      </div>
    </>
  );
}
