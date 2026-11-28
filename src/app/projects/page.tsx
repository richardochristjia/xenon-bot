"use client";
import { PageHeader } from "@/components/Shell";
import { Skeleton } from "@/components/parts";
import { ProjectDot, projectColor } from "@/components/ui";
import { useXenon } from "@/lib/store";

const Health = ({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) => <span className={`hpill ${ok ? "ok" : warn ? "warn" : "bad"}`}>{ok ? "✓" : warn ? "!" : "✕"} {label}</span>;

export default function Projects() {
  const { state, loaded, refresh } = useXenon();
  const check = state.connections.planeCheck;
  return (
    <>
      <PageHeader title="Projects" sub="One Plane label → one repo · edit in the config file" />
      <main className="page">
        {!loaded && <div aria-busy="true" style={{ display: "grid", gap: 12 }}><Skeleton h={40} /><Skeleton h={40} /><Skeleton h={40} /></div>}
        {loaded && !state.projects.length && (
          <section className="empty">
            <h2>Projects didn&apos;t load</h2>
            <span className="muted">The state request failed.</span>
            <button type="button" className="btn" onClick={() => void refresh()}>Retry</button>
          </section>
        )}
        {loaded && !!state.projects.length && (
          <section aria-label="Registered projects">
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
        )}
      </main>
    </>
  );
}
