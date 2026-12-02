"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sortQueue, waitingOnYou, type Milestone, type Priority } from "./domain";

export interface Ticket {
  ref: string; title: string; milestone: Milestone; priority: Priority; updatedAt: string; waitingSince?: string;
  createdAt?: string | null; seen?: boolean; excerpt?: string; draftComment?: string | null; waitStartedAt?: string | null;
  planeState?: string; labels?: string[]; url?: string; queuePosition?: number | null; changedSinceDraft?: boolean;
  pr?: { number: number; title: string; url: string; target?: string; state: string } | null;
  wrongBase?: boolean; review?: { kind: string; url: string; waiting?: boolean; thumbnailUrl?: string | null; sessionId?: string; slotGeneration?: number; openedAt?: string } | null;
  sessionId?: string | null; waitingOnYou?: boolean; closed?: "Done" | "Cancelled" | "Skipped";
  session?: { status: "working" | "waiting_on_you" | "idle" | "ended"; reviewWaiting?: boolean };
}
export interface Session {
  id: string; ticketRef: string; slot: number; status: "working" | "waiting_on_you" | "idle" | "ended" | "failed" | "interrupted";
  waitStartedAt?: string | null; exitCode?: number | null; slotGeneration?: number;
  currentTool?: string | null; lastOutputLine?: string; worktreePath?: string; startedAt?: string; endedAt?: string | null;
}
export interface Project { planeLabel: string; repoPath: string; giteaRepo: string; baseBranch: string; health?: { repoFound: boolean; labelInPlane: boolean } }
export interface Note {
  id: number; kind: string; message?: string; title?: string; body?: string;
  ref?: string; ticketRef?: string; at?: string; createdAt?: string; read: boolean | number;
}
export interface PlaneCheck { missingLabels: string[]; members: { id: string; display_name: string }[] }
export interface XState {
  tickets: Ticket[]; closedTickets: Ticket[]; sessions: Session[]; projects: Project[];
  connections: { planeCheck?: PlaneCheck | null; planeBlocked?: string | null; gitea?: boolean; claude?: boolean };
  notifications: Note[]; unread: number; capacity: { running: number; queued: number; max: number }; lastSync: string | null;
  banner?: { kind: string } | null; syncing?: boolean; me?: string; role?: "owner" | "viewer";
}
export interface Toast { id: number; text: string; kind: "error" | "info" }
export type Theme = "dark" | "light" | "system";

const EMPTY: XState = { tickets: [], closedTickets: [], sessions: [], projects: [], connections: {}, notifications: [], unread: 0, capacity: { running: 0, queued: 0, max: 2 }, lastSync: null };

/** Fills what fixture scenarios or older servers omit so screens can read every field. */
function normalize(raw: any): XState {
  const s = { ...EMPTY, ...raw } as XState;
  const live = s.sessions.filter((x) => ["working", "waiting_on_you", "idle"].includes(x.status)).length;
  // fixture scenarios send bare tickets: derive session link and waiting flag the real API provides
  s.tickets = sortQueue(s.tickets.map((t) => {
    const sess = s.sessions.find((x) => x.ticketRef === t.ref);
    const item = { ...t, sessionId: t.sessionId ?? sess?.id ?? null, session: t.session ?? (sess && { status: (["working", "waiting_on_you", "idle"].includes(sess.status) ? sess.status : "ended") as "ended" }) };
    return { ...item, waitingOnYou: t.waitingOnYou ?? waitingOnYou(item) };
  }));
  s.capacity = raw.capacity ?? { running: live, queued: s.tickets.filter((t) => t.queuePosition).length, max: raw.maxConcurrent ?? 2 };
  s.connections = raw.connections ?? { planeCheck: raw.planeCheck };
  return s;
}

interface Ctx {
  state: XState; loaded: boolean; error: boolean; syncing: boolean; theme: Theme; toasts: Toast[];
  refresh(): Promise<void>; sync(): Promise<void>; setTheme(t: Theme): void; toast(text: string, kind?: Toast["kind"]): void; dismiss(id: number): void;
  post(path: string, body?: unknown): Promise<boolean>;
}
const C = createContext<Ctx | null>(null);
export const useXenon = () => { const c = useContext(C); if (!c) throw new Error("no provider"); return c; };

/** Viewers read only: the server answers 403 to every write, so the UI hides the controls. */
export const useViewer = () => useXenon().state.role === "viewer";

/** Mounted detail only; neither link prefetch nor API reads mark a ticket seen. */
export function useMarkTicketSeen(ref?: string) {
  const { refresh } = useXenon(), viewer = useViewer();
  useEffect(() => {
    if (!ref || viewer) return;
    void fetch(`/api/tickets/${encodeURIComponent(ref)}/seen`, { method: "POST" })
      .then((r) => { if (r.ok) void refresh(); }).catch(() => {});
  }, [ref, refresh, viewer]);
}

const store = (fn: () => void) => { try { fn(); } catch { /* storage blocked */ } };

export function XenonProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<XState>(EMPTY);
  const [loaded, setLoaded] = useState(false), [error, setError] = useState(false), [syncing, setSyncing] = useState(false);
  const [theme, setThemeState] = useState<Theme>("dark"), [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (location.pathname === "/login") return; // signed out: the 401 redirect would loop
    try {
      const r = await fetch("/api/state");
      if (r.status === 401) {
        const j = await r.json().catch(() => ({}));
        location.href = j.reason === "removed" ? "/login?reason=removed" : "/login";
        return;
      }
      if (!r.ok) throw new Error(String(r.status));
      setState(normalize(await r.json())); setError(false); setLoaded(true);
    } catch { setError(true); setLoaded(true); } // keep stale data, never blank the screen
  }, []);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const post = useCallback(async (path: string, body?: unknown) => {
    try {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      if (!r.ok) { toast(`Request failed (${r.status})`, "error"); return false; }
      void refresh();
      return true;
    } catch { toast("Request failed: server unreachable", "error"); return false; }
  }, [refresh, toast]);

  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      const r = await fetch("/api/sync", { method: "POST" });
      if (!r.ok || !(await r.json()).ok) toast("Sync failed", "error");
    } catch { toast("Sync failed: server unreachable", "error"); }
    setSyncing(false);
    await refresh();
  }, [refresh, toast]);

  // theme: "system" resolves through the media query; data-theme is always dark or light
  const setTheme = useCallback((t: Theme) => { setThemeState(t); store(() => localStorage.setItem("xenon-theme", t)); }, []);
  useEffect(() => { store(() => { const t = localStorage.getItem("xenon-theme"); if (t === "dark" || t === "light" || t === "system") setThemeState(t); }); }, []);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: light)");
    const apply = () => { document.documentElement.dataset.theme = theme === "system" ? (mq.matches ? "light" : "dark") : theme; };
    apply(); mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    void refresh();
    let connected = false, ws: WebSocket | undefined, retry: ReturnType<typeof setTimeout>, closed = false;
    const open = () => {
      if (location.pathname === "/login") return;
      ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/events`);
      ws.onopen = () => { if (connected) void refresh(); connected = true; };
      ws.onmessage = (m) => {
        let e: any; try { e = JSON.parse(m.data); } catch { return; }
        if (e.type === "session.preview") {
          setState((s) => ({ ...s, sessions: s.sessions.map((x) => (x.id === String(e.id) ? { ...x, lastOutputLine: String(e.line) } : x)) }));
          return;
        }
        if (e.type === "session.graph") { window.dispatchEvent(new CustomEvent("xenon:graph", { detail: e })); return; } // AgentGraph folds it itself
        if (e.type === "notification.created") {
          const note: Note | undefined = e.notification;
          const text = note?.message ?? note?.title;
          if (text) toast(text, note?.kind === "error" ? "error" : "info");
        }
        clearTimeout(timer.current); timer.current = setTimeout(() => void refresh(), 150);
      };
      ws.onclose = () => { if (!closed) retry = setTimeout(open, 3000); };
    };
    open();
    return () => { closed = true; clearTimeout(retry); ws?.close(); };
  }, [refresh, toast]);

  const value = useMemo(() => ({ state, loaded, error, syncing, theme, toasts, refresh, sync, setTheme, toast, dismiss, post }),
    [state, loaded, error, syncing, theme, toasts, refresh, sync, setTheme, toast, dismiss, post]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

// ---- shared helpers for screens ----
export const AGENT_BY_SLOT = ["he", "ne", "ar", "kr", "rn"] as const;
export const LIVE = ["working", "waiting_on_you", "idle"];
export const agentOf = (s: Session): (typeof AGENT_BY_SLOT)[number] => AGENT_BY_SLOT[s.slot - 1] ?? "he";
export const liveSession = (s: XState, slot: number) => s.sessions.find((x) => x.slot === slot && LIVE.includes(x.status));
// sessions arrive newest first, so the first row per ticket is the newest
export function newestPerTicket(sessions: Session[]): Map<string, Session> {
  const byRef = new Map<string, Session>();
  for (const s of sessions) if (!byRef.has(s.ticketRef)) byRef.set(s.ticketRef, s);
  return byRef;
}
export const ticketOf = (s: XState, ref: string) => s.tickets.find((t) => t.ref === ref) ?? s.closedTickets.find((t) => t.ref === ref);

export function ago(iso?: string | null, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!t) return "";
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
export const waitingCount = (s: XState) => s.tickets.filter((t) => t.waitingOnYou).length;

/** Where a ticket's row leads: gates and unstarted tickets to the ticket page, the rest to the session. */
export const ticketHref = (t: Ticket) => (t.milestone === "prompt_ready" || t.milestone === "needs_info" || !t.sessionId ? `/tickets/${t.ref}` : `/sessions/${t.ref}`);
export const json = <T,>(v: unknown, fallback: T): T => { try { return typeof v === "string" ? JSON.parse(v) : (v as T) ?? fallback; } catch { return fallback; } };
