"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { Avatar, AGENTS, SLOT_AGENTS } from "@/components/Avatar";
import { PageHeader } from "@/components/Shell";
import { Kbd, ProjectDot, projectColor } from "@/components/ui";
import { ago, useXenon, type Theme } from "@/lib/store";

interface Checks { giteaReachable?: boolean; claude?: { tokenSet: boolean; version: string | null } }
interface Audit { at: string; actor: string; action: string; target: string; ok: number }
interface Prefs { autoSync?: boolean; maxConcurrent?: number }

const Pill = ({ ok }: { ok: boolean }) => <span className={`hpill ${ok ? "ok" : "bad"}`}>{ok ? "✓ OK" : "✕ Error"}</span>;
const Health = ({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) => <span className={`hpill ${ok ? "ok" : warn ? "warn" : "bad"}`}>{ok ? "✓" : warn ? "!" : "✕"} {label}</span>;

export default function Settings() {
  const { state, theme, setTheme, toast } = useXenon();
  const [checks, setChecks] = useState<Checks>({}), [audit, setAudit] = useState<Audit[]>([]), [prefs, setPrefs] = useState<Prefs>({}), [busy, setBusy] = useState(false);
  const check = state.connections.planeCheck, max = prefs.maxConcurrent ?? state.capacity.max;

  const runChecks = async () => {
    setBusy(true);
    const r = await fetch("/api/checks", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    if (r?.ok) { setChecks(await r.json()); toast("Checks finished"); } else toast("Checks failed", "error");
    setBusy(false);
  };
  useEffect(() => {
    void runChecks();
    fetch("/api/audit").then((r) => r.json()).then((j) => setAudit(j.audit ?? [])).catch(() => {});
    fetch("/api/settings").then((r) => r.json()).then(setPrefs).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const claudeOk = !!checks.claude?.tokenSet && !!checks.claude?.version;
  const conns = [
    { name: "Plane", mono: "P", sub: "Project: Frontend Work", ok: !check?.foreignMembers.length, rows: [["Label check", check?.missingLabels.length ? `${check.missingLabels.length} missing` : "all present"], ["Foreign members", String(check?.foreignMembers.length ?? 0)]], hint: check?.foreignMembers.length ? "Remove other members from Frontend Work" : "" },
    { name: "Gitea", mono: "G", sub: "Token for PRs and pushes", ok: !!state.connections.gitea && checks.giteaReachable !== false, rows: [["Token", state.connections.gitea ? "set" : "missing"], ["Reachable", checks.giteaReachable === undefined ? "unknown" : checks.giteaReachable ? "yes" : "no"]], hint: state.connections.gitea ? "" : "set GITEA_TOKEN in .env" },
    { name: "Claude Code", mono: "C", sub: "CLI used for agent sessions", ok: claudeOk, rows: [["CLI", checks.claude?.version ?? "not found"], ["OAuth token", checks.claude?.tokenSet ? "set" : "missing"]], hint: claudeOk ? "" : "run claude setup-token" },
  ];
  const themes: Theme[] = ["dark", "light", "system"];

  return (
    <>
      <PageHeader title="Projects & settings" sub="Local only · projects live in the config file" actions={false}>
        <span className="muted">{state.me}</span>
        <button type="button" className="btn" onClick={() => void runChecks()} disabled={busy} aria-busy={busy}>Run all checks</button>
        <button type="button" className="btn" onClick={() => void fetch("/auth/logout", { method: "POST" }).then(() => (location.href = "/login"))}>Sign out</button>
      </PageHeader>
      <main className="page">
        <section aria-label="Connections"><h2 className="sec">Connections</h2>
          <div className="cards">{conns.map((c) => (
            <article key={c.name} className={`card${c.ok ? "" : " badcard"}`}>
              <div className="cardrow"><span className="logomark">{c.mono}</span><span><b>{c.name}</b><br /><span className="muted">{c.sub}</span></span><span style={{ flex: 1 }} /><Pill ok={c.ok} /></div>
              <dl className="kv">{c.rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className="mono">{v}</dd></Fragment>)}</dl>
              {c.hint && <span className="err">Fix: {c.hint}</span>}
            </article>))}</div>
        </section>

        <section id="projects" aria-label="Registered projects"><h2 className="sec">Registered projects <span className="muted">one Plane label → one repo</span></h2>
          <div className="tablewrap"><table className="tbl">
            <thead><tr><th>Plane label</th><th>Local repo path</th><th>Gitea repo</th><th>Base</th><th>Health</th><th>Actions</th></tr></thead>
            <tbody>{state.projects.map((p) => (
              <tr key={p.planeLabel}>
                <td><ProjectDot label={p.planeLabel} /> <b>{p.planeLabel}</b> <span className="muted">{projectColor(p.planeLabel).stack}</span></td>
                <td className="mono">{p.repoPath}</td><td className="mono">{p.giteaRepo}</td><td className="mono">{p.baseBranch}</td>
                <td><Health ok={!!p.health?.repoFound} label="repo" /> <Health ok={!!p.health?.labelInPlane} warn label={p.health?.labelInPlane ? "label" : "label missing"} /></td>
                <td><button type="button" className="btn small" disabled title="Edit projects in the config file">Edit</button> <button type="button" className="btn small" disabled title="Edit projects in the config file">Remove</button></td>
              </tr>))}</tbody>
          </table></div>
          {!!check?.missingLabels.length && <div className="banner warn" role="alert">Plane check: {check.missingLabels.map((l) => `label ${l} was not found in Frontend Work`).join("; ")}. Tickets for it can&apos;t be routed until the label exists.</div>}
        </section>

        <section className="cards two" aria-label="Sessions and appearance">
          <article className="card"><h3>Sessions <span className="muted">Each slot has a fixed agent from the noble crew.</span></h3>
            <div className="cardrow"><span>Max concurrent sessions</span><b className="mono">{max}</b><span className="muted">set in config</span></div>
            <div className="slots">{SLOT_AGENTS.slice(0, 5).map((a, i) => <div key={a} className="slot"><span style={i < max ? undefined : { opacity: 0.35 }}><Avatar agent={a} size={40} /></span><b>{AGENTS[a].name}</b><span className="muted">slot {i + 1}</span></div>)}</div>
            <dl className="kv"><dt>Branch pattern</dt><dd className="mono">xenon/{"{ref}"}/{"{slug}"}</dd><dt>Default base</dt><dd className="mono">{state.projects[0]?.baseBranch ?? "development"}</dd></dl>
          </article>
          <article className="card"><h3>Appearance &amp; sync <span className="muted">The terminal stays dark in both themes.</span></h3>
            <div className="cardrow"><span>Theme</span><span className="seg" role="group" aria-label="Theme">{themes.map((t) => <button type="button" key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</span></div>
            <div className="cardrow"><span>Auto-sync with Plane</span><b>{prefs.autoSync ? "on" : "off"}</b><span className="muted">manual Sync <Kbd>S</Kbd></span></div>
            <div className="cardrow"><span>Keyboard shortcuts</span><button type="button" className="link" onClick={() => window.dispatchEvent(new Event("xenon:help"))}>View all (?)</button></div>
          </article>
        </section>

        <section aria-label="Audit log"><h2 className="sec">Audit log</h2>
          <div className="tablewrap"><table className="tbl">
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>OK</th></tr></thead>
            <tbody>{audit.map((a, i) => <tr key={i}><td className="mono" title={a.at}>{ago(a.at)} ago</td><td>{a.actor}</td><td className="mono">{a.action}</td><td className="mono">{a.target}</td><td>{a.ok ? "✓" : "✕"}</td></tr>)}
              {!audit.length && <tr><td colSpan={5} className="muted">No entries yet.</td></tr>}</tbody>
          </table></div>
        </section>
        <Link href="/queue" className="muted">Back to queue</Link>
      </main>
    </>
  );
}
