"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { AGENTS, SLOT_AGENTS } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Skeleton, Timeline, plain } from "@/components/parts";
import { Kbd, MILESTONE, MilestoneLabel, PriorityBars, PRIORITY_LABEL, ProjectBadge, projectOf, toneOf } from "@/components/ui";
import { ago, json, liveSession, ticketOf, useMarkTicketSeen, useViewer, useXenon } from "@/lib/store";

interface Detail {
  ticket: { title: string; state?: string; priority: string; labels: string; assignees: string; body_html?: string; url?: string; updated_at?: string };
  draft: { kind: string; model: string; confidence: string; files_looked_at: string; prompt: string; plane_comment: string; block_kind?: string; created_at: string } | null;
  blockReason: string | null;
}
const CONF = { low: 1, medium: 2, high: 3 } as const;

export default function TicketPage() {
  const { ref } = useParams<{ ref: string }>(), router = useRouter();
  const { state, post, toast, loaded, refresh } = useXenon();
  useMarkTicketSeen(ref);
  const viewer = useViewer();
  const t = ticketOf(state, ref);
  const [d, setD] = useState<Detail | null>(null), [missing, setMissing] = useState(false);
  const [text, setText] = useState(""), [orig, setOrig] = useState(""), [saved, setSaved] = useState<number | null>(null), [open, setOpen] = useState(true);
  const loadedFor = useRef<string>("");
  const reg = state.projects.map((p) => p.planeLabel);

  const load = useCallback(async () => {
    const r = await fetch(`/api/tickets/${encodeURIComponent(ref)}`).catch(() => null);
    if (!r?.ok) { setMissing(r?.status === 404); return; }
    const j = (await r.json()) as Detail;
    setD(j);
    // a new draft (milestone or draft time changed) replaces the editor; otherwise keep the owner's edits
    const key = `${ref}|${j.draft?.created_at}`;
    if (loadedFor.current !== key) {
      loadedFor.current = key;
      const body = j.draft?.kind === "needs_info" ? j.draft.plane_comment : j.draft?.prompt ?? "";
      setText(body); setOrig(body);
    }
  }, [ref]);
  useEffect(() => { void load(); }, [load, t?.milestone, t?.updatedAt]);

  // closed tickets are read-only: no milestone-driven controls, whatever their stored milestone says
  const ms = t?.closed ? undefined : t?.milestone;
  const isNeeds = ms === "needs_info", isGate = ms === "prompt_ready", drafting = ms === "drafting";
  // autosave the prompt 800 ms after the last keystroke (Gate 1 only)
  useEffect(() => {
    if (viewer || !isGate || text === orig && saved === null) return;
    const h = setTimeout(async () => {
      const r = await fetch(`/api/tickets/${ref}/prompt`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
      if (r?.ok) setSaved(Date.now()); else toast("Autosave failed", "error");
    }, 800);
    return () => clearTimeout(h);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const queuePos = t?.queuePosition ?? (state.capacity.running >= state.capacity.max ? state.capacity.queued + 1 : null);
  const approve = async () => {
    const r = await fetch(`/api/tickets/${ref}/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    if (!r?.ok) { toast(`Approve failed${r ? ` (${r.status})` : ""}`, "error"); return; }
    const j = await r.json().catch(() => ({}));
    await refresh();
    router.push(j.sessionId ? `/sessions/${ref}` : "/queue");
  };
  const act = async (a: "redraft" | "draft" | "skip") => { if (await post(`/api/tickets/${ref}/${a}`) && a === "skip") router.push("/queue"); };
  const comment = async () => { if (await post(`/api/tickets/${ref}/comment`, { text })) toast("Posted to Plane"); };
  const primary = isNeeds ? comment : approve;

  // shortcuts: cmd+enter and a approve or post, r redraft, x skip, e open in Plane, esc back
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("textarea,input,select");
      if (viewer) { if (e.key === "e" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && d?.ticket.url) window.open(d.ticket.url, "_blank", "noreferrer"); else if (e.key === "Escape") router.push("/queue"); return; }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && (isGate || isNeeds)) { e.preventDefault(); void primary(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "a" && isGate) void approve();
      else if (e.key === "r" && (isGate || isNeeds)) void act("redraft");
      else if (e.key === "x" && (isGate || isNeeds || ms === "new")) void act("skip");
      else if (e.key === "e" && d?.ticket.url) window.open(d.ticket.url, "_blank", "noreferrer");
      else if (e.key === "Escape") router.push("/queue");
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }); // handlers close over fresh state each render

  if (missing || (loaded && !t && !d)) return <><PageHeader title={ref} actions={false} /><main className="page"><p>Ticket not found. <Link href="/queue">Back to queue</Link></p></main></>;
  if (!d || !t) return <><PageHeader title={ref} actions={false} /><main className="page"><Skeleton h={24} w="60%" /><Skeleton h={200} /></main></>;

  const labels = json<string[]>(d.ticket.labels, []), assignees = json<any[]>(d.ticket.assignees, []);
  const dr = d.draft, files = json<string[]>(dr?.files_looked_at, []);
  const project = projectOf(t, reg), proj = state.projects.find((p) => p.planeLabel === project);
  const free = SLOT_AGENTS.find((_, i) => i + 1 <= state.capacity.max && !liveSession(state, i + 1));
  const prio = t.priority;
  const reason = isNeeds ? (dr?.block_kind === "multiple_labels" ? { title: `Blocked: ${labels.filter((l) => reg.includes(l)).length} project labels.`, body: dr.plane_comment }
    : dr?.block_kind === "no_label" ? { title: "No project label", body: `Add one of: ${reg.join(", ")}` } : { title: "Needs more information", body: "Xenon drafted clarifying questions for Plane." }) : null;
  const sessionLink = t.sessionId ? <Link className="btn" href={`/sessions/${ref}`}>Go to session</Link> : null;

  return (
    <>
      <PageHeader title={ref} sub="Queue / ticket" actions={false}>
        <span className="muted">{!viewer && !t.closed && <><Kbd>⌘↵</Kbd> {isNeeds ? "post" : "approve"} · <Kbd>r</Kbd> redraft · <Kbd>x</Kbd> skip · </>}<Kbd>e</Kbd> open in Plane · <Kbd>esc</Kbd> back</span>
        <Link className="btn" href="/queue">Queue</Link>
        {d.ticket.url && <a className="btn" href={d.ticket.url} target="_blank" rel="noreferrer">Open in Plane ↗</a>}
      </PageHeader>
      <main className="page ticket">
        <div className="tmain">
          <header className="thead">
            <div className="cardrow">
              <span className={`mlabel ${toneOf(t)}`}>{MILESTONE[t.milestone].label}</span>
              <ProjectBadge label={project} />
              <PriorityBars p={prio} /><span className="muted">{PRIORITY_LABEL[prio]}</span>
              <span className="muted">· Plane state {d.ticket.state ?? "unknown"} · updated {ago(d.ticket.updated_at)} ago</span>
            </div>
            <h1 className="ttitle">{d.ticket.title}</h1>
            {isNeeds && <div className="cardrow">{labels.map((l) => <ProjectBadge key={l} label={l} />)}</div>}
            {assignees.length > 0 && <div className="cardrow muted">Assignees {assignees.map((a, i) => <span key={i} className="initials" title={typeof a === "string" ? a : a.display_name}>{(typeof a === "string" ? a : a.display_name ?? "?").split(/\s+/).map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()}</span>)}</div>}
          </header>

          {reason && <div className="callout" role="alert"><b>{reason.title}</b> {reason.body}</div>}
          {t.closed && <div className="callout" role="status">{t.closed === "Skipped" ? "Skipped" : `Closed in Plane (${t.closed})`}</div>}
          {t.changedSinceDraft && !t.closed && <div className="callout" role="status">The ticket changed in Plane after this draft. Redraft to refresh it.</div>}
          {d.blockReason && ms === "new" && <div className="callout warnbox" role="alert">Drafting blocked: {d.blockReason}</div>}

          <section className="card">
            <button type="button" className="link sec" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} Description from Plane</button>
            {open && (plain(d.ticket.body_html) ? <p className="desc">{plain(d.ticket.body_html)}</p> : <p className="muted"><i>No description in Plane.</i></p>)}
          </section>

          {(isGate || isNeeds) && (
            <section className="card" aria-label={isNeeds ? "Comment for Plane" : "Prompt for the coding agent"}>
              <div className="cardrow"><b>{isNeeds ? "Comment for Plane" : "Prompt for the coding agent"}</b>
                <span className="muted">{isNeeds ? "drafted by Xenon · editable" : text === orig ? "unchanged from Xenon's draft" : "edited"}</span><span style={{ flex: 1 }} />
                {!viewer && <button type="button" className="link" disabled={text === orig} onClick={() => setText(orig)}>Reset to draft</button>}</div>
              <textarea className={isNeeds ? "editor sans" : "editor"} value={text} readOnly={viewer} onChange={(e) => setText(e.target.value)} aria-label={isNeeds ? "Comment" : "Prompt"} spellCheck={false} />
              <div className="muted">{text.length} chars{isGate && saved ? ` · autosaved ${ago(new Date(saved).toISOString())} ago` : ""}</div>
            </section>
          )}

          {drafting && (
            <section className="card" aria-live="polite">
              <b>Xenon is drafting {ref}{project ? ` · ${project}` : ""}</b>
              <ul className="steps"><li>✓ Read the ticket</li><li>◌ Scanning repo</li><li className="muted">○ Write the prompt</li></ul>
              <Skeleton h={14} /><Skeleton h={14} w="80%" /><Skeleton h={14} w="60%" />
            </section>
          )}

          {ms === "new" && !viewer && <section className="card cardrow"><button type="button" className="btn amber" disabled={!!d.blockReason} onClick={() => void act("draft")}>Draft prompt</button><span className="muted">Xenon reads the ticket and the repo and proposes a prompt. Nothing is written to Plane.</span></section>}
          {!["new", "drafting", "prompt_ready", "needs_info"].includes(ms!) && <section className="card cardrow"><MilestoneLabel t={t} />{sessionLink}{t.pr && <a href={t.pr.url} target="_blank" rel="noreferrer">PR #{t.pr.number} ↗</a>}</section>}

          {(isGate || isNeeds) && !viewer && (
            <div className="sticky">
              {isGate && <button type="button" className="btn amber" disabled={!text.trim() || !!d.blockReason || !!t.queuePosition} onClick={() => void approve()}>
                {t.queuePosition ? `Queued · position ${t.queuePosition}` : queuePos ? `Approve and queue · position ${queuePos}` : "Approve and start session"} <Kbd>⌘↵</Kbd></button>}
              {isNeeds && <button type="button" className="btn amber" disabled={!text.trim()} onClick={() => void comment()}>Post to Plane <Kbd>⌘↵</Kbd></button>}
              <button type="button" className="btn" disabled={!!d.blockReason} onClick={() => void act("redraft")}>Redraft <Kbd>r</Kbd></button>
              <button type="button" className="btn" onClick={() => void act("skip")}>Skip <Kbd>x</Kbd></button>
              <span className="muted">{isNeeds ? "The ticket stays in Needs info until the next sync finds exactly one label and a description." : "Approving moves the Plane ticket to In Progress and posts a comment."}</span>
            </div>
          )}
        </div>

        <aside className="tside">
          {drafting ? <section className="card"><Skeleton h={20} w="50%" /><Skeleton h={12} /><Skeleton h={12} w="70%" /></section> : dr && (
            <section className="card">
              <div className="cardrow"><Avatar agent="xe" size={40} /><span><b>Draft by Xenon</b><br /><span className="muted">{files.length ? `read the ticket and ${files.length} files · ` : ""}{ago(dr.created_at)} ago</span></span></div>
              {isNeeds ? (
                <><b>What Xenon checked</b>
                  <ul className="checks"><li>{labels.filter((l) => reg.includes(l)).length === 1 ? "✓" : "✕"} Exactly one project label</li><li>{plain(d.ticket.body_html) ? "✓" : "✕"} Has a description</li></ul></>
              ) : (
                <>
                  <dl className="kv"><dt>Model</dt><dd className="mono">{dr.model}</dd>
                    <dt>Confidence</dt><dd><span className="conf" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= (CONF[dr.confidence as keyof typeof CONF] ?? 1) ? "on" : ""} />)}</span> {dr.confidence}</dd></dl>
                  {files.length > 0 && <><b>Files looked at · {files.length}</b><ul className="mono files">{files.map((f) => <li key={f}>{f}</li>)}</ul></>}
                </>
              )}
            </section>
          )}
          {isGate && (
            <section className="card"><b>On approve</b>
              <dl className="kv"><dt>Agent</dt><dd>{free ? `${AGENTS[free].name} picks it up` : "All slots busy, it queues"}</dd><dt>Branch</dt><dd className="mono">xenon/{ref}/…</dd>
                <dt>Base</dt><dd className="mono">{proj?.baseBranch ?? "development"}</dd><dt>Plane</dt><dd>{d.ticket.state ?? "Todo"} → In Progress, plus a comment</dd></dl></section>
          )}
          <section className="card"><b>Milestones</b><Timeline milestone={t.milestone} /></section>
        </aside>
      </main>
    </>
  );
}
