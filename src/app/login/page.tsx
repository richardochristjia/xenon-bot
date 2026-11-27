"use client";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";

const MESSAGES: Record<string, string> = {
  invalid_token: "Plane rejected that token. Check it and try again.",
  not_allowed: "This token belongs to another Plane user. Only the owner can sign in.",
  rate_limited: "Too many attempts. Wait a minute and try again.",
  plane_unreachable: "Couldn't reach Plane. Try again in a moment.",
};

export default function Login() {
  const [token, setToken] = useState(""), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await fetch("/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: token.trim() }) });
      if (r.ok) { location.href = "/"; return; }
      setError(MESSAGES[(await r.json().catch(() => ({}))).error] ?? "Sign in failed.");
    } catch { setError(MESSAGES.plane_unreachable); }
    setBusy(false);
  };
  return (
    <main className="loginpage">
      <form className="logincard card" onSubmit={submit}>
        <Avatar agent="xe" status="static" size={56} />
        <h1>Sign in to xenon</h1>
        <label htmlFor="tok">Plane API token</label>
        <div className="cardrow">
          <input id="tok" className="search tokenin" type={show ? "text" : "password"} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby="loginhelp" required />
          <button type="button" className="btn" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
        </div>
        {error && <p className="err" role="alert">{error}</p>}
        <button type="submit" className="btn amber" disabled={busy || !token.trim()} aria-busy={busy}>{busy ? "Checking…" : "Sign in"}</button>
        <p id="loginhelp" className="muted">Find it in Plane → Profile settings → API tokens. The token is checked once and isn&apos;t stored.</p>
      </form>
    </main>
  );
}
