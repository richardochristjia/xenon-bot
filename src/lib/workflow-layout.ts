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
