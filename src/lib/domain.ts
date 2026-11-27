export type Priority = "urgent" | "high" | "medium" | "low" | "none";
export type Milestone =
  | "new" | "drafting" | "needs_info" | "prompt_ready" | "planning" | "plan_ready"
  | "shipping" | "pr_open" | "done" | "failed";

export interface QueueItem {
  ref: string; milestone: Milestone; priority: Priority; updatedAt: string;
  /** when it started waiting; falls back to updatedAt (shortcut: no wait-start column yet) */
  waitingSince?: string;
  session?: { status: "working" | "waiting_on_you" | "idle" | "ended"; reviewWaiting?: boolean };
}

const PRIORITY: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
const time = (s: string) => Date.parse(s) || 0;

export function waitingOnYou(t: QueueItem): boolean {
  return ["prompt_ready", "plan_ready", "needs_info"].includes(t.milestone)
    || t.session?.status === "waiting_on_you" || t.session?.reviewWaiting === true;
}

const running = (t: QueueItem) => !!t.session && t.session.status !== "ended";
const group = (t: QueueItem) => (waitingOnYou(t) ? 0 : running(t) ? 1 : 2);

/** HANDOFF §3: waiting (priority, oldest wait), running, rest (priority, newest update). */
export function sortQueue<T extends QueueItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ga = group(a), gb = group(b);
    if (ga !== gb) return ga - gb;
    const p = PRIORITY[a.priority] - PRIORITY[b.priority];
    if (ga === 0) return p || time(a.waitingSince ?? a.updatedAt) - time(b.waitingSince ?? b.updatedAt);
    return ga === 2 ? p || time(b.updatedAt) - time(a.updatedAt) : time(b.updatedAt) - time(a.updatedAt);
  });
}
