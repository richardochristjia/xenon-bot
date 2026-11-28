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
