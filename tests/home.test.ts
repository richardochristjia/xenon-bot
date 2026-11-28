import { describe, expect, it } from "vitest";
import { homeSlots } from "../src/lib/home.ts";
import type { Session, Ticket, XState } from "../src/lib/store.tsx";

const ticket = (ref: string, fields: Partial<Ticket> = {}): Ticket => ({
  ref, title: ref, milestone: "new", priority: "none", updatedAt: "2026-11-29T00:00:00Z", ...fields,
});
const session = (id: string, ticketRef: string, fields: Partial<Session> = {}): Session => ({
  id, ticketRef, slot: 1, status: "working", ...fields,
});
const state = (tickets: Ticket[], sessions: Session[], max = 2): XState => ({
  tickets, sessions, projects: [], connections: {}, notifications: [], unread: 0,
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
