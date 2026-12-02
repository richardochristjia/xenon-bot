"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { Avatar, AGENTS } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Terminal } from "@/components/Terminal";
import { Timeline } from "@/components/parts";
import { AgentGraph } from "@/components/AgentGraph";
import { Workflow } from "@/components/Workflow";
import type { Workflow as WorkflowData } from "@/lib/workflow-layout";
import { Kbd, MilestoneLabel, ProjectBadge, projectOf, StatusChip } from "@/components/ui";
import { ago, agentOf, json, LIVE, newestPerTicket, ticketOf, useMarkTicketSeen, useViewer, useXenon, type Session, type Ticket } from "@/lib/store";

interface Detail { session: { id: string; worktree?: string }; pr: Ticket["pr"]; wrongBase: boolean; review: Ticket["review"]; writebacks: { id: number; kind: string; payload: string; ok: number; error?: string; at: string }[]; endable?: boolean }
const confirmEnd = (end: () => void) => { if (window.confirm("End this session? Claude stops; you can resume it later.")) end(); };
const RELAUNCHABLE = ["failed", "interrupted"];
const tabLabel = (s: Session) => `${AGENTS[agentOf(s)].name} · ${s.status === "waiting_on_you" ? "waiting on you" : s.status === "working" ? s.currentTool ?? "working" : s.status}`;
const summary = (w: Detail["writebacks"][number]) => { const p = json<Record<string, string>>(w.payload, {}); return w.kind === "state" ? `State → ${p.state ?? ""}` : `Comment: ${(p.text ?? "").slice(0, 40)}`; };

export default function SessionPage() {
  const params = useParams<{ ref: string }>();
  const { state, post, refresh, toast } = useXenon();
  const [active, setActive] = useState(params.ref), [split, setSplit] = useState<string | null>(null);
  const viewer = useViewer();
  const [d, setD] = useState<Detail | null>(null), [hist, setHist] = useState(false);
  useEffect(() => setActive(params.ref), [params.ref]);
  const [view, setView] = useState<"terminal" | "workflow" | "graph">("terminal");
  useEffect(() => { try { const v = sessionStorage.getItem("xenon:session:view"); if (v === "workflow" || v === "graph") setView(v); } catch {} }, []);
  const pickView = (v: "terminal" | "workflow" | "graph") => { setView(v); try { sessionStorage.setItem("xenon:session:view", v); } catch {} };
  const wfOn = view === "workflow", gOn = view === "graph", off = view !== "terminal";
  const [wf, setWf] = useState<WorkflowData | null>(null), [wfErr, setWfErr] = useState(false);

  // one tab per live session, plus the session this URL names even when it has ended; newest row per ticket
  const byRef = newestPerTicket(state.sessions);
  const tabs = [...byRef.values()].filter((s) => LIVE.includes(s.status) || s.ticketRef === params.ref).sort((a, b) => a.slot - b.slot);
  const cur = byRef.get(active), t = ticketOf(state, active);
  const sid = cur?.id, status = cur?.status;
  useMarkTicketSeen(sid ? active : undefined);
  useMarkTicketSeen(split && tabs.some((s) => s.ticketRef === split) ? split : undefined);

  useEffect(() => {
    if (!sid) { setD(null); return; }
    let off = false;
    fetch(`/api/sessions/${sid}`).then((r) => (r.ok ? r.json() : null)).then((j) => !off && setD(j)).catch(() => {});
    return () => { off = true; };
  }, [sid, status, t?.milestone, t?.pr?.state, t?.wrongBase, state.banner?.kind]);

  const live = LIVE.includes(status ?? "");
  useEffect(() => {
    setWf(null); setWfErr(false);
    if (!sid || !wfOn) return;
    let off = false;
    const load = () => fetch(`/api/sessions/${sid}/workflow`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (!off) { setWf(j); setWfErr(false); } }).catch(() => { if (!off) setWfErr(true); });
    void load();
    const iv = live ? setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000) : undefined;
    return () => { off = true; clearInterval(iv); };
  }, [sid, status, wfOn, live]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault(); e.stopPropagation();
        setSplit((s) => (s ? null : tabs.find((x) => x.ticketRef !== active)?.ticketRef ?? null));
      } else if (e.key === "o" && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest("textarea,input,.xterm") && d?.review?.url) window.open(d.review.url, "_blank", "noreferrer");
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  });

  const pick = (ref: string) => { setActive(ref); history.replaceState(null, "", `/sessions/${ref}`); };
  const reg = state.projects.map((p) => p.planeLabel), project = t && projectOf(t, reg), proj = state.projects.find((p) => p.planeLabel === project);
  const shown = new Set([active, ...(split ? [split] : [])]);
  const review = d?.review ?? t?.review, pr = d?.pr ?? t?.pr;
  const retry = async (id: number) => { await post(`/api/writebacks/${id}/retry`); void refresh(); };
  const reconnecting = state.banner?.kind === "reconnecting";

  return (
    <>
      <PageHeader title="Sessions" sub="Live terminals" actions={false}>
        <span className="seg" role="group" aria-label="Session view">
          <button type="button" aria-pressed={view === "terminal"} onClick={() => pickView("terminal")}>Terminal</button>
          <button type="button" aria-pressed={wfOn} onClick={() => pickView("workflow")}>Workflow</button>
          <button type="button" aria-pressed={gOn} onClick={() => pickView("graph")}>Graph</button>
        </span>
        <button type="button" className="btn" disabled={tabs.length < 2} onClick={() => setSplit(split ? null : tabs.find((x) => x.ticketRef !== active)?.ticketRef ?? null)}>Split view <Kbd>⌘\</Kbd></button>
      </PageHeader>
      <div className="tabs" role="tablist">
        {tabs.map((s) => (
          <button type="button" key={s.id} role="tab" aria-selected={s.ticketRef === active} className={`tab${s.ticketRef === active ? " sel" : ""}`} onClick={() => pick(s.ticketRef)}>
            <Avatar agent={agentOf(s)} size={24} />
            <span><b className="mono">{s.ticketRef}</b><br /><span className="muted">{tabLabel(s)}</span></span>
            <i className={s.status === "waiting_on_you" ? "diamond" : "dot"} />
            <kbd>⌘{s.slot}</kbd>
          </button>
        ))}
        {!tabs.length && <span className="muted pad">No sessions yet. Approve a ticket to start one.</span>}
      </div>
      {cur && !t && (
        <div className="ticketbar">
          <Avatar agent={agentOf(cur)} size={30} /><b>{AGENTS[agentOf(cur)].name}</b>
          <span className="mono">{cur.ticketRef}</span>
          <span style={{ flex: 1 }} /><StatusChip s={cur} />
          {!viewer && LIVE.includes(cur.status) && d?.endable && <button type="button" className="btn" onClick={() => confirmEnd(() => void post(`/api/sessions/${cur.id}/end`))}>End session</button>}
          {!viewer && cur.status === "ended" && <button type="button" className="btn strong" onClick={() => void post(`/api/sessions/${cur.id}/resume`)}>Resume</button>}
          <span className="muted">started {ago(cur.startedAt)} ago</span>
        </div>
      )}
      {cur && t && (
        <>
          <div className="ticketbar">
            <Avatar agent={agentOf(cur)} size={30} /><b>{AGENTS[agentOf(cur)].name}</b>
            <Link href={`/tickets/${t.ref}`} className="mono">{t.ref}</Link><ProjectBadge label={project} /><span className="ellipsis">{t.title}</span>
            <span style={{ flex: 1 }} /><MilestoneLabel t={t} /><StatusChip s={cur} />
            {!viewer && LIVE.includes(cur.status) && d?.endable && <button type="button" className="btn" onClick={() => confirmEnd(() => void post(`/api/sessions/${cur.id}/end`))}>End session</button>}
            <span className="muted">started {ago(cur.startedAt)} ago</span>
          </div>
          {RELAUNCHABLE.includes(status ?? "") && (
            <div className="banner bad" role="alert">
              <b>{status === "failed" ? "Failed · ended without a PR" : "Interrupted · server restarted"}</b> <span className="mono ellipsis">{cur.lastOutputLine}</span><span style={{ flex: 1 }} />
              {!viewer && <><button type="button" className="btn strong" onClick={() => void post(`/api/sessions/${cur.id}/resume`)}>Resume</button>
              <button type="button" className="btn" onClick={() => void post(`/api/sessions/${cur.id}/restart`)}>Start over</button></>}
              <button type="button" className="btn" onClick={() => setHist(!hist)}>Open terminal history</button>
            </div>
          )}
          {status === "ended" && (
            <div className="banner" role="status">
              <b>Ended{t.pr ? ` · PR #${t.pr.number}` : ""}</b><span style={{ flex: 1 }} />
              {!viewer && <button type="button" className="btn strong" onClick={() => void post(`/api/sessions/${cur.id}/resume`)}>Resume</button>}
            </div>
          )}
        </>
      )}
      <main className="sessgrid">
        {wfOn && <div className="wfpane">{cur ? <Workflow data={wf} err={wfErr && !wf} pr={pr} live={live} /> : <p className="muted pad">No session selected.</p>}</div>}
        {gOn && <div className="wfpane">{cur ? <AgentGraph sid={cur.id} live={live} waiting={status === "waiting_on_you"} leadName={AGENTS[agentOf(cur)].name} /> : <p className="muted pad">No session selected.</p>}</div>}
        <div className={`panes${split ? " split" : ""}`} style={off ? { display: "none" } : undefined}>
          {tabs.map((s) => <div key={s.id} className="pane" hidden={!shown.has(s.ticketRef)}>
            {split && <div className="panehead mono">{s.ticketRef} · {AGENTS[agentOf(s)].name}</div>}
            <Terminal sid={s.id} live={LIVE.includes(s.status)} visible={!off && shown.has(s.ticketRef)} focusKey={split} />
            {!LIVE.includes(s.status) && shown.has(s.ticketRef) && <div className="termend mono">{s.status === "failed" ? "Session failed." : s.status === "interrupted" ? "Session interrupted." : "Session ended."} {(hist || !RELAUNCHABLE.includes(s.status)) && s.lastOutputLine ? `Last output: ${s.lastOutputLine}` : ""}</div>}
          </div>)}
          {cur && reconnecting && <div className="termnote" role="status">Reconnecting… Restoring terminal history</div>}
        </div>
        {t && (
          <aside className="tside" tabIndex={0} aria-label="Ticket details">
            {review && (
              <section className="card">
                <div className="cardrow"><span className="chip waiting"><i className="diamond" />{review.waiting ? "Review waiting" : "Review"}</span></div>
                <b>Lavish {review.kind} page</b>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="thumb" src={review.thumbnailUrl ?? `/api/thumbs/${sid}.png`} alt="Static preview of the review page" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <span className="muted">preview only</span>
                <a className="btn amber" href={review.url} target="_blank" rel="noreferrer">Open review ↗ <Kbd>o</Kbd></a>
              </section>
            )}
            <section className="card"><b>Milestones</b><Timeline milestone={t.milestone} /></section>
            <section className="card"><b>Worktree</b>
              <dl className="kv"><dt>Path</dt><dd className="mono ellipsis">{d?.session.worktree ?? cur?.worktreePath ?? ""}</dd><dt>Repo</dt><dd>{project ?? ""}</dd><dt>Base</dt><dd className="mono">{proj?.baseBranch ?? "development"}</dd></dl></section>
            <section className="card"><b>Pull request</b>
              {pr ? (
                <>
                  <div className="cardrow"><span className={`chip ${pr.state === "merged" ? "ended" : "working"}`}>{pr.state === "merged" ? "Merged" : "Open"}</span><a href={pr.url} target="_blank" rel="noreferrer">#{pr.number} {pr.title}</a></div>
                  <span className="muted mono">→ {pr.target ?? "?"} · Gitea</span>
                  {(d?.wrongBase ?? t.wrongBase) && <div className="callout" role="alert"><b>Wrong base.</b> This PR does not target {proj?.baseBranch ?? "development"}.
                    {!viewer && <button type="button" className="btn small" onClick={() => void post(`/api/tickets/${t.ref}/retarget`).then((ok) => ok && toast("Retargeted"))}>Retarget</button>}</div>}
                </>
              ) : <p className="muted dashed">Pull request appears here once the agent opens one.</p>}
            </section>
            <section className="card"><b>Plane write-back</b>
              {(d?.writebacks ?? []).length === 0 && <span className="muted">Nothing written yet.</span>}
              {(d?.writebacks ?? []).map((w) => (
                <div key={w.id} className={`wb${w.ok ? "" : " bad"}`}>
                  <span aria-hidden="true">{w.ok ? "✓" : "✕"}</span><span className="ellipsis">{summary(w)}{w.ok ? "" : ` failed · ${w.error ?? ""}`}</span>
                  {w.ok || viewer ? <span className="muted mono">{ago(w.at)}</span> : <button type="button" className="btn small" onClick={() => void retry(w.id)}>Retry</button>}
                </div>
              ))}
            </section>
          </aside>
        )}
      </main>
    </>
  );
}
