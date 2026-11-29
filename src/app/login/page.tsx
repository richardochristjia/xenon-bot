"use client";
import { useEffect, useState } from "react";
import { Avatar, type AgentId, type AvatarStatus } from "@/components/Avatar";
import { AtomO } from "@/components/ui";

const MESSAGES: Record<string, [string, string]> = {
  invalid_token: ["Plane rejected that token.", "Check that you copied all of it, or create a new one."],
  not_allowed: ["This account isn't in Frontend Work.", "Ask the owner to add you to the Frontend Work project in Plane, then sign in again after the next Sync."],
  rate_limited: ["Too many attempts.", "Wait a minute and try again."],
  plane_unreachable: ["Couldn't reach Plane.", "Check that Plane is up, then try again."],
};

const CREW: AgentId[] = ["he", "ne", "ar", "kr", "rn"];
const NAMES: Record<string, string> = { he: "Helium", ne: "Neon", ar: "Argon", kr: "Krypton", rn: "Radon" };
const RADII = [120, 210, 320, 450, 600], ELECTRONS = [2, 8, 18, 18, 8], SECS = [60, 90, 130, 175, 230];
const RIDERS: { agent: AgentId; ring: number; deg: number; status: AvatarStatus }[] = [
  { agent: "he", ring: 1, deg: 60, status: "working" }, { agent: "ne", ring: 2, deg: 75, status: "working" },
  { agent: "ar", ring: 2, deg: 185, status: "idle" }, { agent: "kr", ring: 3, deg: 82, status: "working" },
  { agent: "rn", ring: 4, deg: 150, status: "idle" },
];
// Round to 2 decimals: browsers keep style lengths to 6 significant digits (max coordinate 1200 fits), so raw floats read back differently on hydration.
// Node/browser last-digit float differences may add to it (unconfirmed); rounding absorbs those too.
const r2 = (v: number) => Math.round(v * 100) / 100;
const at = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { left: r2(r + r * Math.sin(a)), top: r2(r - r * Math.cos(a)) };
};

function Orbits() {
  return (
    <div className="orbits" aria-hidden="true">
      <div className="nucleus"><Avatar agent="xe" status="working" size={64} /></div>
      {RADII.map((r, i) => {
        const dir = i % 2 ? "reverse" : "normal", back = i % 2 ? "normal" : "reverse";
        const dot = (deg: number, lit: boolean, key: string) => {
          const p = at(r, deg);
          return <i key={key} className={lit ? "electron lit" : "electron"} style={{ left: p.left, top: p.top, ...(lit && i === 4 ? { background: "var(--amber)" } : {}) }} />;
        };
        return (
          <div key={r} className="ring" style={{ width: r * 2, height: r * 2, animationDuration: `${SECS[i]}s`, animationDirection: dir }}>
            {Array.from({ length: ELECTRONS[i] }, (_, k) => dot((360 / ELECTRONS[i]) * k + i * 17, k === 0, `e${k}`))}
            {RIDERS.filter((d) => d.ring === i).map((d) => {
              const p = at(r, d.deg);
              return (
                <span key={d.agent} className="rider" style={{ left: p.left, top: p.top }}>
                  <span className="upright" style={{ animationDuration: `${SECS[i]}s`, animationDirection: back }}><Avatar agent={d.agent} status={d.status} size={44} /></span>
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export default function Login() {
  const [token, setToken] = useState(""), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [code, setCode] = useState(""), [removed, setRemoved] = useState(false);
  useEffect(() => setRemoved(new URLSearchParams(location.search).get("reason") === "removed"), []);
  useEffect(() => {
    if (code !== "rate_limited") return;
    const t = setTimeout(() => setCode(""), 60_000);
    return () => clearTimeout(t);
  }, [code]);
  const msg = code ? MESSAGES[code] ?? ["Sign in failed.", "Try again."] : null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setCode("");
    try {
      const r = await fetch("/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: token.trim() }) });
      if (r.ok) { location.href = "/"; return; }
      setCode((await r.json().catch(() => ({}))).error ?? "unknown");
    } catch { setCode("plane_unreachable"); }
    setBusy(false);
  };
  return (
    <main className="loginpage">
      <section className="loginleft">
        <div>
          <div className="wordmark"><AtomO size={40} /><span>xenon</span></div>
          <p className="agentcon">AGENT CONSOLE</p>
        </div>
        <div className="logintext">
          <h1>Watch the crew work through Frontend Work.</h1>
          <p className="muted">Every agent session, its live terminal and each ticket&apos;s status, in one place. Sign in with the Plane account you already use.</p>
          <div className="crewrow" aria-hidden="true">
            {CREW.map((a) => <span key={a} className="crewcard"><Avatar agent={a} status="static" size={64} /><small>{NAMES[a]}</small></span>)}
          </div>
          <div className="whobox">
            <h2>Who gets in</h2>
            <p><span className="rolechip owner">Owner</span> Drafts prompts, approves tickets and runs sessions.</p>
            <p><span className="rolechip">Viewer</span> Any member of the Frontend Work project in Plane. Sees agents, terminals and task status. Read-only.</p>
          </div>
        </div>
        <p className="muted loginfoot">Access follows Frontend Work membership and updates on each Sync.</p>
      </section>
      <section className="loginright">
        <Orbits />
        <div className="loginwrap">
          {removed && <p className="banner warn" role="status">You were signed out because your Plane account is no longer in Frontend Work.</p>}
          <form className="logincard card" onSubmit={submit}>
            <h2>Sign in</h2>
            <p className="muted">Paste your personal Plane API token.</p>
            <label htmlFor="tok">Plane API token</label>
            <div className="cardrow">
              <input id="tok" className="search tokenin" type={show ? "text" : "password"} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false}
                aria-invalid={code === "invalid_token" || code === "not_allowed"} aria-describedby={msg ? "loginhelp loginerr" : "loginhelp"} required />
              <button type="button" className="btn" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
            </div>
            <p id="loginhelp" className="muted">Checked once with Plane, never stored. You stay signed in for 7 days.</p>
            {msg && <div id="loginerr" className="banner bad" role="alert"><strong>{msg[0]}</strong> {msg[1]}</div>}
            <button type="submit" className="btn amber" disabled={busy || !token.trim() || code === "rate_limited"} aria-busy={busy}>
              {busy && <i className="spinner" aria-hidden="true" />}{busy ? "Checking with Plane…" : "Sign in"}
            </button>
            <details>
              <summary>Where do I get a token?</summary>
              <ol>
                <li>In Plane, open Profile settings, then API tokens.</li>
                <li>Add a token named <code>xenon</code> and copy it.</li>
                <li>Paste it here.</li>
              </ol>
            </details>
          </form>
          <p className="muted">Not in Frontend Work? Ask the owner to add you to the project in Plane.</p>
        </div>
      </section>
    </main>
  );
}
