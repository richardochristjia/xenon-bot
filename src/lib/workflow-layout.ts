export type Lane = "you" | "session" | "runner" | "helpers";
export type WStatus = "done" | "active" | "waiting" | "failed" | "skipped" | "queued";
export interface WStep {
  id: string; lane: Lane; kind: "task" | "gate" | "start" | "end"; label: string; status: WStatus;
  model?: string; at?: string; durMs?: number; output?: string; nested?: number;
}
export interface WHandoff {
  step: string; from: Lane; to: Lane; toName: string; what: string;
  state: "handed" | "answered" | "approved" | "active" | "failed"; at?: string; gave?: string; took?: string;
}
export interface Workflow {
  gone?: boolean; live: boolean; tier?: "S" | "M" | "L"; loop?: string;
  planned?: number; finished?: number; steps: WStep[]; handoffs: WHandoff[];
}

const COL = 124, NW = 100, NH = 40, LH = 50, X0 = 14;
const LANES: Lane[] = ["you", "session", "runner", "helpers"];
export interface WBox { id: string; step: WStep; x: number; y: number; w: number; h: number }
export interface WEdge { to: string; lane: Lane; state: "done" | "live" | "next"; d: string; head: string; sx: number; sy: number }

export function layout(steps: WStep[]): { width: number; height: number; boxes: WBox[]; edges: WEdge[] } {
  const boxes = steps.map((s, i): WBox => {
    const cy = LANES.indexOf(s.lane) * LH + LH / 2, c = X0 + i * COL;
    const [dx, w, h] = s.kind === "task" ? [0, NW, NH] : s.kind === "gate" ? [6, 26, 26] : [10, 18, 18];
    return { id: s.id, step: s, x: c + dx, y: cy - h / 2, w, h };
  });
  const edges = boxes.slice(1).map((b, i): WEdge => {
    const a = boxes[i], sx = a.x + a.w, sy = a.y + a.h / 2, tx = b.x - 1.5, ty = b.y + b.h / 2, xm = sx + 5;
    const k = ty > sy ? 4 : -4;
    const d = sy === ty ? `M ${sx} ${sy} H ${tx}`
      : `M ${sx} ${sy} H ${xm - 3} Q ${xm + 1} ${sy} ${xm + 1} ${sy + k} V ${ty - k} Q ${xm + 1} ${ty} ${xm + 5} ${ty} H ${tx}`;
    const st = b.step.status;
    return { to: b.id, lane: b.step.lane, sx, sy, d,
      head: `M ${tx - 5.5} ${ty - 3.5} L ${tx} ${ty} L ${tx - 5.5} ${ty + 3.5} Z`,
      state: st === "queued" ? "next" : st === "active" || st === "waiting" ? "live" : "done" };
  });
  return { width: X0 * 2 + steps.length * COL, height: LANES.length * LH, boxes, edges };
}
