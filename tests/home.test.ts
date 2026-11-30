import { describe, expect, it } from "vitest";
import { homeAttention, homeFeed, homeSessionAction, homeSlots } from "../src/lib/home.ts";
import type { Session, Ticket, XState } from "../src/lib/store.tsx";

const ticket = (ref: string, fields: Partial<Ticket> = {}): Ticket => ({
  ref, title: ref, milestone: "new", priority: "none", updatedAt: "2026-11-29T00:00:00Z", ...fields,
});
const session = (id: string, ticketRef: string, fields: Partial<Session> = {}): Session => ({
  id, ticketRef, slot: 1, status: "working", ...fields,
});
const state = (tickets: Ticket[], sessions: Session[], max = 2): XState => ({
  tickets, closedTickets: [], sessions, projects: [], connections: {}, notifications: [], unread: 0,
  capacity: { running: 0, queued: 0, max }, lastSync: null,
});

describe("homeSlots", () => {
  it("shows only latest recoverable assignment; a reused or disabled slot never revives it", () => {
    const old = session("old", "A", { status: "failed", exitCode: 1, slotGeneration: 1 });
    const failed = ticket("A", { milestone: "failed" });
    expect(homeSlots(state([failed], [old]))[0].session).toBe(old);
    const newer = session("new", "B", { status: "ended", slotGeneration: 2 });
    expect(homeSlots(state([failed], [old, newer]))[0].session).toBeUndefined();
    const retry = session("retry", "A", { slot: 2, slotGeneration: 2 });
    expect(homeSlots(state([failed], [retry, old]))[0].session).toBeUndefined();
    expect(homeSlots(state([failed], [retry, old]))[1].session).toBe(retry);
    expect(homeSlots(state([failed], [retry], 1))[1]).toMatchObject({ enabled: false, session: undefined });
    expect(homeSlots(state([], [old]))[0].session).toBeUndefined();
  });
});

describe("homeFeed", () => {
  it("lists only the tickets it is given, so closed tickets in state never reach it", () => {
    const open = ticket("OPEN", { createdAt: "2026-11-01T00:00:00Z" });
    const st = { ...state([open], []), closedTickets: [ticket("DONE", { createdAt: "2026-11-02T00:00:00Z", closed: "Done" as const })] };
    expect(homeFeed(st.tickets).map((t) => t.ref)).toEqual(["OPEN"]);
  });
});

describe("homeAttention", () => {
  it("dedupes waiting agents and ticket requests and orders by priority, transition time and ref", () => {
    const plan = ticket("PLAN", { milestone: "plan_ready", priority: "urgent", review: { kind: "plan", url: "https://review.example/plan", sessionId: "plan", slotGeneration: 2 } });
    const generic = ticket("WAIT", { milestone: "planning", priority: "urgent" });
    const gate = ticket("GATE", { milestone: "prompt_ready", priority: "high" });
    const info = ticket("INFO", { milestone: "needs_info", priority: "high" });
    const planSession = session("plan", "PLAN", { slot: 2, status: "waiting_on_you", slotGeneration: 2 });
    const waitingSession = session("wait", "WAIT", { status: "waiting_on_you", waitStartedAt: "2026-11-27T00:00:00Z" });
    const previewLooksBinary = { ...waitingSession, lastOutputLine: "Apply now? [y/n]" };
    const s = state([info, generic, gate, plan], [planSession, previewLooksBinary]);
    const { waiting, requests } = homeAttention(s);
    expect([...waiting]).toEqual(["plan", "wait"]);
    expect(requests.map((r) => [r.ticket.ref, r.kind, r.action.href])).toEqual([
      ["WAIT", "Session wait", "/sessions/WAIT"], ["PLAN", "Gate 2", "https://review.example/plan"],
      ["GATE", "Gate 1", "/tickets/GATE"], ["INFO", "Needs info", "/tickets/INFO"],
    ]);
    planSession.status = "working";
    expect(homeAttention(s).waiting.has("plan")).toBe(true);
    planSession.slotGeneration = 3;
    expect(homeAttention(s).waiting.has("plan")).toBe(false);
    planSession.status = "waiting_on_you";
    expect(homeSessionAction(planSession, plan)).toEqual({ label: "Open terminal", href: "/sessions/PLAN" });
    if (!plan.review) throw new Error("fixture review missing");
    plan.review.slotGeneration = 3;
    plan.review.url = "javascript:void(0)";
    expect(homeSessionAction(planSession, plan).label).toBe("Open terminal");
    expect(homeSessionAction({ ...planSession, status: "failed" }, plan).label).toBe("Open recovery");
  });
});

describe("homeFeed", () => {
  it("sorts by creation precision, then ref; never uses edit time for unknown dates", () => {
    const rows = [ticket("U2", { updatedAt: "2027-01-01T00:00:00Z" }), ticket("U1", { createdAt: null }),
      ticket("B", { createdAt: "2026-11-01T00:00:00.000151Z" }), ticket("Z", { createdAt: "2026-11-01T00:00:00.000182Z" }),
      ticket("A", { createdAt: "2026-11-01T00:00:00.000151Z" })];
    expect(homeFeed(rows).map((t) => t.ref)).toEqual(["Z", "A", "B", "U1", "U2"]);
  });
});
