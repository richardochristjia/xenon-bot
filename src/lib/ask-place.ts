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
