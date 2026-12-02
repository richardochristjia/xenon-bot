export type Side = "left" | "right";

/** A press that moved this far (px) is a drag, not a click. */
export const isDrag = (dx: number, dy: number) => Math.hypot(dx, dy) >= 4;

/** Short status for a tool step: a file name for Read, plain words for searches (a raw Grep regex is noise and can be very long). */
export const stepLabel = (tool: string, path: string) =>
  tool === "Read" ? `Reading ${path.split("/").pop() || "a file"}` : tool === "Glob" ? "Looking for files…" : "Searching the code…";

/** Snap a launcher centred at `at` to the nearest side; `bottom` is its distance from the viewport bottom, kept 24px clear of both edges. */
export function placeLauncher(at: { x: number; y: number }, vp: { w: number; h: number }, size = 76): { side: Side; bottom: number } {
  const bottom = vp.h - at.y - size / 2;
  return { side: at.x < vp.w / 2 ? "left" : "right", bottom: Math.max(24, Math.min(bottom, vp.h - size - 24)) };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line for a collapsed steps pill: Read counts as files, Grep and Glob as searches. */
export function stepSummary(steps: { name: string }[]): string {
  const files = steps.filter((s) => s.name === "Read").length, searches = steps.filter((s) => s.name === "Grep" || s.name === "Glob").length;
  const parts = [files && `Looked at ${plural(files, "file", "files")}`, searches && `${files ? "searched" : "Searched"} ${plural(searches, "time", "times")}`].filter(Boolean);
  return parts.join(" · ");
}

/** A step as a verb and what it touched, for the opened steps list. */
export const stepLine = (s: { name: string; path: string }): { verb: string; what: string } =>
  ({ verb: s.name === "Read" ? "Read" : s.name === "Glob" ? "Looked for" : "Searched for", what: s.path });

/** True when the view is within `px` of the bottom, so new text should keep it following. */
export const nearBottom = (el: { scrollHeight: number; scrollTop: number; clientHeight: number }, px = 48) =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= px;

export type HistoryGroup = "Today" | "This week" | "Older";
const WEEK = 7 * 864e5;

/** Today is the same local calendar day; This week is the last 7 days before that. */
export function historyGroup(updatedAt: string, now: Date): HistoryGroup {
  const d = new Date(updatedAt);
  if (d.toDateString() === now.toDateString()) return "Today";
  return now.getTime() - d.getTime() < WEEK ? "This week" : "Older";
}

/** "just now" / "N min ago" / "N h ago" today, a short weekday this week, else "Nov 14". */
export function historyTime(updatedAt: string, now: Date): string {
  const d = new Date(updatedAt), g = historyGroup(updatedAt, now);
  if (g === "Today") {
    const m = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 6e4));
    return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
  }
  return d.toLocaleDateString("en-US", g === "This week" ? { weekday: "short" } : { month: "short", day: "numeric" });
}
