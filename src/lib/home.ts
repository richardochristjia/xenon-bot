import { AGENT_BY_SLOT, LIVE, type Session, type Ticket, type XState } from "./store";

const time = (value?: string | null) => value ? Date.parse(value) : NaN;
const newest = (a: Session, b: Session) => (b.slotGeneration ?? 0) - (a.slotGeneration ?? 0)
  || (time(b.startedAt) || 0) - (time(a.startedAt) || 0) || b.id.localeCompare(a.id);

export function homeSlots(state: XState) {
  const ordered = [...state.sessions].sort(newest);
  return AGENT_BY_SLOT.map((agent, index) => {
    const slot = index + 1, enabled = slot <= state.capacity.max;
    const occupant = ordered.find((s) => s.slot === slot);
    const occupied = ordered.find((s) => s.slot === slot && LIVE.includes(s.status));
    const ticket = state.tickets.find((t) => t.ref === occupant?.ticketRef);
    const latestForTicket = occupant && ordered.find((s) => s.ticketRef === occupant.ticketRef);
    const recoverable = ticket && occupant && latestForTicket === occupant && !ticket.pr && !ticket.queuePosition
      && ["planning", "plan_ready", "shipping", "failed"].includes(ticket.milestone)
      && (occupant.status === "interrupted" || (occupant.status === "failed" && ticket.milestone === "failed"));
    const session = enabled ? occupied ?? (recoverable ? occupant : undefined) : undefined;
    return { slot, agent, session, enabled, ticket: state.tickets.find((t) => t.ref === session?.ticketRef) };
  });
}

export type HomeAction = { label: string; href: string; external?: boolean };
const terminal = (ref: string): HomeAction => ({ label: "Open terminal", href: `/sessions/${encodeURIComponent(ref)}` });

function currentReview(ticket: Ticket, session: Session) {
  const r = ticket.review;
  if (ticket.milestone !== "plan_ready" || r?.kind !== "plan" || r.waiting === false || r.sessionId !== session.id
    || r.slotGeneration !== session.slotGeneration || !LIVE.includes(session.status)) return;
  try {
    const url = new URL(r.url);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return r;
  } catch { /* no usable review URL */ }
}

export function homeSessionAction(session: Session, ticket?: Ticket): HomeAction {
  const review = ticket && currentReview(ticket, session);
  if (review) return { label: "Open review", href: review.url, external: true };
  const action = terminal(session.ticketRef);
  return ["failed", "interrupted"].includes(session.status) ? { ...action, label: "Open recovery" } : action;
}

export type HomeRequest = {
  ticket: Ticket; session?: Session; kind: "Gate 1" | "Gate 2" | "Needs info" | "Session wait";
  waitingSince: string; action: HomeAction;
};
const priority = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
const rank = (t: Ticket) => priority[t.priority] ?? priority.none;

export function homeAttention(state: XState) {
  const live = [...state.sessions].filter((s) => LIVE.includes(s.status)).sort(newest);
  const byTicket = new Map(state.tickets.map((t) => [t.ref, t]));
  const waiting = new Set(live.filter((s) => {
    const t = byTicket.get(s.ticketRef);
    return s.status === "waiting_on_you" || (t && currentReview(t, s));
  }).map((s) => s.id));
  const requests = state.tickets.flatMap((ticket): HomeRequest[] => {
    const { ref, milestone, updatedAt } = ticket;
    if (milestone === "prompt_ready" || milestone === "needs_info") {
      const gate = milestone === "prompt_ready";
      return [{ ticket, kind: gate ? "Gate 1" : "Needs info", waitingSince: ticket.waitStartedAt ?? updatedAt,
        action: { label: gate ? (ticket.queuePosition ? "View queued prompt" : "Review prompt") : "Review comment", href: `/tickets/${encodeURIComponent(ref)}` } }];
    }
    const session = live.find((s) => s.ticketRef === ref && waiting.has(s.id));
    if (!session) return [];
    const review = currentReview(ticket, session), gate = milestone === "plan_ready";
    return [{ ticket, session, kind: gate ? "Gate 2" : "Session wait",
      waitingSince: (gate ? ticket.waitStartedAt ?? review?.openedAt : null) ?? session.waitStartedAt ?? updatedAt,
      action: homeSessionAction(session, ticket) }];
  });
  requests.sort((a, b) => rank(a.ticket) - rank(b.ticket) || (time(a.waitingSince) || 0) - (time(b.waitingSince) || 0) || a.ticket.ref.localeCompare(b.ticket.ref));
  return { waiting, requests };
}

export function homeFeed(tickets: Ticket[]) {
  const created = (t: Ticket) => { const at = time(t.createdAt); return Number.isFinite(at) ? at : -Infinity; };
  // Date.parse rounds to milliseconds; break same-millisecond ties using Plane's remaining precision.
  const submillis = (t: Ticket) => t.createdAt?.match(/\.\d{3}(\d+)/)?.[1].replace(/0+$/, "") ?? "";
  return [...tickets].sort((a, b) => created(b) - created(a) || submillis(b).localeCompare(submillis(a)) || a.ref.localeCompare(b.ref));
}
