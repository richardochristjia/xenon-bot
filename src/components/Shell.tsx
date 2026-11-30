"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AskWidget } from "./AskWidget";
import { AtomO, Kbd } from "./ui";
import { homeAttention } from "@/lib/home";
import { ago, liveSession, ticketHref, useViewer, useXenon, waitingCount, XenonProvider } from "@/lib/store";

const ICONS: Record<string, string> = {
  agents: "M12 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM9 9.5v.5M15 9.5v.5M6 20c1.5-2.5 3.5-3.5 6-3.5s4.5 1 6 3.5",
  queue: "M4 6h16M4 12h16M4 18h10",
  sessions: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM7 9l3 3-3 3M13 15h4",
  projects: "M3 7l9-4 9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4",
  settings: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
};
const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={d} /></svg>
);

function Rail() {
  const path = usePathname(), { state, theme, setTheme } = useXenon(), viewer = useViewer();
  const n = path === "/" ? homeAttention(state).waiting.size : waitingCount(state);
  const items = [
    { id: "agents", label: "Agents", href: "/", on: path === "/" },
    { id: "queue", label: "Queue", href: "/queue", on: path === "/queue" },
    { id: "sessions", label: "Sessions", href: "/sessions", on: path.startsWith("/sessions") },
    { id: "projects", label: "Projects", href: "/projects", on: path === "/projects" },
    { id: "settings", label: "Settings", href: "/settings", on: path === "/settings" },
  ];
  const next = { dark: "light", light: "system", system: "dark" } as const;
  return (
    <nav className="rail" aria-label="Main">
      <div className="logo" title="xenon"><AtomO size={40} /></div>
      {items.filter((i) => !(viewer && i.id === "settings")).map((i) => (
        <Link key={i.id} href={i.href} className="railitem" aria-current={i.on ? "page" : undefined}>
          <Icon d={ICONS[i.id]} />{i.label}
          {i.id === "agents" && n > 0 && <span className="badge" aria-label={`${n} waiting`}>{n}</span>}
        </Link>
      ))}
      <div style={{ flex: 1 }} />
      {viewer && <span className="railitem viewer-badge">Viewer</span>}
      <button type="button" className="railitem themebtn" onClick={() => setTheme(next[theme])} aria-label={`Theme: ${theme}. Switch to ${next[theme]}`}>
        {theme === "dark" ? "Dark" : theme === "light" ? "Light" : "Auto"}
      </button>
    </nav>
  );
}

export function CapacityMeter() {
  const path = usePathname(), { state } = useXenon(), { running, queued, max } = state.capacity;
  const waiting = path === "/" ? homeAttention(state).waiting : null;
  return (
    <span className="capacity" title="Running sessions">
      <span className="pips" aria-hidden="true">
        {Array.from({ length: path === "/" ? max : 5 }, (_, index) => index + 1).map((slot) => {
          const s = liveSession(state, slot);
          const cls = slot > max ? "off" : s && (waiting ? waiting.has(s.id) : s.status === "waiting_on_you") ? "waiting" : s ? "working" : "";
          return <i key={slot} className={cls} />;
        })}
      </span>
      <span className="mono">{running} / {max} running · {queued} queued</span>
    </span>
  );
}

export function SyncButton() {
  const { state, syncing: requested, error, sync } = useXenon(), viewer = useViewer();
  const syncing = requested || !!state.syncing;
  const failed = error || ["network", "auth", "error"].includes(state.banner?.kind ?? "");
  const when = state.lastSync ? `Synced ${ago(state.lastSync)} ago` : "Never synced";
  return (
    <>
      <span className={`sync-when muted${failed ? " err" : ""}`}>{failed ? `Sync failed · ${state.lastSync ? ago(state.lastSync) + " stale" : "no data"}` : when}</span>
      {!viewer && <button type="button" className="btn" onClick={() => void sync()} disabled={syncing} aria-busy={syncing}>
        {syncing ? <><span className="spinner" aria-hidden="true" />Syncing</> : <>Sync <Kbd>S</Kbd></>}
      </button>}
    </>
  );
}

export function PlaneCheckPill() {
  const { state } = useXenon(), [open, setOpen] = useState(false);
  const c = state.connections.planeCheck;
  const issues = [...(c?.missingLabels ?? []).map((l) => `Missing label in Plane: ${l}`)];
  if (!issues.length) return null;
  return (
    <span className="pop-wrap plane-check-wrap">
      <button type="button" className="pill warn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.01" /></svg>
        Plane check · {issues.length}
      </button>
      {open && <div className="popover" role="dialog" aria-label="Plane check"><ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        {state.connections.planeBlocked && <p className="muted">Drafting blocked: {state.connections.planeBlocked}</p>}</div>}
    </span>
  );
}

export function Bell() {
  const { state, refresh, post } = useXenon(), viewer = useViewer(), [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const c = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("keydown", k); addEventListener("mousedown", c);
    return () => { removeEventListener("keydown", k); removeEventListener("mousedown", c); };
  }, [open]);
  const Row = viewer ? "div" : "button"; // viewers can't mark read, so the rows are plain text
  const read = async (id: number) => { await fetch(`/api/notifications/${id}/read`, { method: "POST" }); void refresh(); };
  return (
    <span className="pop-wrap bell-wrap" ref={box}>
      <button type="button" className="iconbtn" aria-label={`Notifications, ${state.unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 21h4" size={16} />
        {state.unread > 0 && <span className="badge small">{state.unread}</span>}
      </button>
      {open && (
        <div className="popover wide right" role="dialog" aria-label="Notifications">
          <div className="pophead"><b>Notifications</b>
            {!viewer && <button type="button" className="link" disabled={!state.unread} onClick={() => void post("/api/notifications/read-all")}>Mark all read</button>}</div>
          {state.notifications.length === 0 && <p className="muted pad">Nothing yet.</p>}
          {state.notifications.map((n) => (
            <Row type={viewer ? undefined : "button"} key={n.id} className={`note${n.read ? "" : " unread"}`} onClick={viewer ? undefined : () => void read(n.id)}>
              <i className={n.kind === "waiting" ? "diamond amber" : `dot ${n.kind === "error" || n.kind === "writeback_failed" ? "red" : n.kind === "success" ? "green" : ""}`} />
              <span><b>{n.message ?? n.title}</b>{n.body && <span className="muted"> {n.body}</span>}</span>
              <span className="muted mono">{ago(n.at ?? n.createdAt)}</span>
            </Row>
          ))}
        </div>
      )}
    </span>
  );
}

/** S3 progress line and S4/S8 banners under the header; stale data stays on screen. */
function StateBanner() {
  const { state, error, syncing, sync, toast } = useXenon(), viewer = useViewer(), kind = error ? "state_network" : state.banner?.kind;
  useEffect(() => { if (kind === "writeback_failed") toast("Couldn't post to Plane. The session keeps running.", "error"); }, [kind, toast]);
  const stale = state.lastSync ? `Showing data from ${ago(state.lastSync)} ago.` : "";
  return (
    <>
      {(syncing || state.syncing) && <div className="progress" role="status"><span className="spinner" aria-hidden="true" />Pulling from Plane…<i /></div>}
      {kind === "state_network" && <div className="banner bad" role="alert"><b>Couldn&apos;t load Xenon state</b> {stale}</div>}
      {kind === "error" && <div className="banner bad" role="alert"><b>Plane sync failed</b> {stale}<span style={{ flex: 1 }} />{!viewer && <button type="button" className="btn small" onClick={() => void sync()}>Retry</button>}</div>}
      {kind === "network" && <div className="banner bad" role="alert"><b>Couldn&apos;t reach Plane</b> {stale}<span style={{ flex: 1 }} />{!viewer && <button type="button" className="btn small" onClick={() => void sync()}>Retry</button>}</div>}
      {kind === "auth" && <div className="banner bad" role="alert"><b>Plane rejected the token (401)</b> Sign in again to keep syncing. {stale}<span style={{ flex: 1 }} />{!viewer && <Link className="btn small" href="/settings">Reconnect</Link>}</div>}
      {kind === "writeback_failed" && <div className="banner bad" role="alert"><b>Plane write-back failed</b> The session keeps running. Retry it from the session&apos;s Plane log.</div>}
    </>
  );
}

const SHORTCUTS: [string, string][] = [
  ["S", "Sync"], ["n", "Next item waiting on you"], ["⌘1 to ⌘5", "Select an agent on Home; open the session elsewhere"], ["/", "Focus search (Queue)"], ["j / k", "Move selection (Queue)"],
  ["↵", "Open selected"], ["o", "Open Lavish review"], ["e", "Open ticket in Plane"], ["a or ⌘↵", "Approve (Gate 1) or post comment (Needs info)"],
  ["r", "Redraft"], ["x", "Skip"], ["⌘\\", "Toggle split view (Session)"], ["?", "This sheet"], ["esc", "Back or close"],
];

/** Global shortcuts (HANDOFF §9). Outside the terminal and inputs only, except cmd+1-5 which always switch session. */
function Shortcuts() {
  const router = useRouter(), path = usePathname(), { state, sync } = useXenon(), viewer = useViewer(), [help, setHelp] = useState(false);
  useEffect(() => {
    const open = () => setHelp(true);
    window.addEventListener("xenon:help", open);
    return () => window.removeEventListener("xenon:help", open);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const slot = Number(e.key);
      if (path !== "/" && (e.metaKey || e.ctrlKey) && slot >= 1 && slot <= 5) {
        e.preventDefault(); e.stopPropagation();
        const s = liveSession(state, slot);
        if (s) router.push(`/sessions/${s.ticketRef}`);
        return;
      }
      if (e.key === "Escape") { setHelp(false); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.("input,textarea,select,.xterm,[contenteditable]")) return;
      if (e.key === "?") setHelp((h) => !h);
      else if (path !== "/" && !viewer && e.key.toLowerCase() === "s") void sync();
      else if (path !== "/" && e.key === "n") {
        const w = state.tickets.filter((t) => t.waitingOnYou), at = w.findIndex((t) => path.endsWith(`/${t.ref}`));
        const next = w[(at + 1) % (w.length || 1)];
        if (next) router.push(ticketHref(next));
      }
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [state, path, router, sync, viewer]);
  if (!help) return null;
  return (
    <div className="scrim" onClick={() => setHelp(false)}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="pophead"><b>Keyboard shortcuts</b><button type="button" className="link" onClick={() => setHelp(false)}>Close <Kbd>esc</Kbd></button></div>
        <dl className="kv shortcuts">{SHORTCUTS.map(([k, v]) => <Fragment key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></Fragment>)}</dl>
        <p className="muted pad">When the terminal has focus it receives every key except ⌘1 to ⌘5 and ⌘\.</p>
      </div>
    </div>
  );
}

/** Page header: title and subtitle left, page-specific extras, then the shared actions. */
export function PageHeader({ title, sub, children, actions = true }: { title: string; sub?: string; children?: ReactNode; actions?: boolean }) {
  return (
    <>
      <header className="pagehead">
        <div><h1>{title}</h1>{sub && <div className="muted">{sub}</div>}</div>
        <div className="actions">
          {children}
          {actions && <><CapacityMeter /><PlaneCheckPill /><SyncButton /><Bell /></>}
        </div>
      </header>
      <StateBanner />
    </>
  );
}

function Toasts() {
  const { toasts, dismiss } = useXenon();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span>{t.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname(), { state } = useXenon(), n = path === "/" ? homeAttention(state).waiting.size : waitingCount(state);
  if (path === "/login") return <>{children}</>;
  return (
    <div className={`app${path === "/" ? " home-shell" : ""}`}>
      <Rail />
      <div className="main">{children}</div>
      <span className="sr" aria-live="polite">{path === "/" ? `${n} agents need you` : n ? `${n} waiting on you` : ""}</span>
      <Toasts />
      <Shortcuts />
      <AskWidget />
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return <XenonProvider><Frame>{children}</Frame></XenonProvider>;
}
