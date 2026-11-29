import type { Milestone, Priority } from "@/lib/domain";
import type { Session, Ticket } from "@/lib/store";

export const PROJECT_COLORS: Record<string, { dot: string; bg: string; fg: string; stack: string }> = {
  NHCS_ESS_MSS: { dot: "#2DD4BF", bg: "#123B37", fg: "#7DEBDB", stack: "React + Vite" },
  NHCS_Frontend: { dot: "#A78BFA", bg: "#2A2245", fg: "#C9B8FF", stack: "Nuxt 2" },
  Athenix_Frontend: { dot: "#F472B6", bg: "#3B1C33", fg: "#F9A8D4", stack: "Nuxt 3" },
  "klip-frontend": { dot: "#A3E635", bg: "#26360F", fg: "#C6F27A", stack: "React 19 + Vite" },
  "HCPlus Mobile": { dot: "#7DD3FC", bg: "#14304A", fg: "#A9E2FD", stack: "Flutter" },
};
const NEUTRAL = { dot: "#8B95A3", bg: "#1E242C", fg: "#C2CAD4", stack: "" };
export const projectColor = (label?: string) => (label && PROJECT_COLORS[label]) || NEUTRAL;
/** The single registered label of a ticket, or undefined when it has none or several. */
export const projectOf = (t: Ticket, registered: string[]) => {
  const m = (t.labels ?? []).filter((l) => registered.includes(l));
  return m.length === 1 ? m[0] : undefined;
};

export function ProjectDot({ label }: { label?: string }) {
  return <span className="pdot" style={{ background: projectColor(label).dot }} aria-hidden="true" />;
}
export function ProjectBadge({ label }: { label?: string }) {
  const c = projectColor(label);
  return <span className="pbadge" style={{ background: c.bg, color: c.fg }}><ProjectDot label={label} />{label ?? "no label"}</span>;
}

const BARS: Record<Priority, number> = { urgent: 3, high: 3, medium: 2, low: 1, none: 0 };
export function PriorityBars({ p }: { p: Priority }) {
  if (p === "urgent") return <span className="prio urgent" role="img" aria-label="Priority urgent">!</span>;
  return (
    <span className="prio" role="img" aria-label={`Priority ${p}`}>
      {[7, 10, 13].map((h, i) => <i key={h} style={{ height: h, background: i < BARS[p] ? "var(--text2)" : "var(--track-future)" }} />)}
    </span>
  );
}

export const MILESTONE: Record<Milestone, { label: string; step: number; tone: Tone }> = {
  new: { label: "New", step: 0, tone: "neutral" },
  drafting: { label: "Drafting", step: 1, tone: "running" },
  needs_info: { label: "Needs info", step: 1, tone: "waiting" },
  prompt_ready: { label: "Gate 1 · Prompt ready", step: 2, tone: "waiting" },
  planning: { label: "Planning", step: 3, tone: "running" },
  plan_ready: { label: "Gate 2 · Plan ready", step: 4, tone: "waiting" },
  shipping: { label: "Shipping", step: 5, tone: "running" },
  pr_open: { label: "PR open", step: 6, tone: "success" },
  done: { label: "Done", step: 7, tone: "success" },
  failed: { label: "Failed", step: 3, tone: "failure" },
};
export type Tone = "neutral" | "running" | "waiting" | "success" | "failure";

/** Tone of a ticket's milestone: planning turns amber when its session waits. */
export const toneOf = (t: Ticket): Tone => (t.milestone === "planning" && t.waitingOnYou ? "waiting" : MILESTONE[t.milestone].tone);

export function Track({ step, tone, dim }: { step: number; tone: Tone; dim?: boolean }) {
  return (
    <span className="track" aria-hidden="true" style={dim ? { opacity: 0.5 } : undefined}>
      {Array.from({ length: 8 }, (_, i) => {
        const gate = i === 2 || i === 4;
        const cls = i < step ? "done" : i === step ? `cur ${tone}` : gate ? "future gate" : "future";
        return <i key={i} className={`${cls}${gate ? " gate" : ""}`} />;
      })}
    </span>
  );
}

export function MilestoneLabel({ t }: { t: Ticket }) {
  return <span className={`mlabel ${toneOf(t)}`}>{MILESTONE[t.milestone].label}</span>;
}

export function StatusChip({ s }: { s?: Pick<Session, "status" | "currentTool"> | null }) {
  if (!s) return null;
  if (s.status === "waiting_on_you") return <span className="chip waiting"><i className="diamond" />Waiting on you</span>;
  if (s.status === "working") return <span className="chip working mono"><i className="dot" />working{s.currentTool ? ` · ${s.currentTool}` : ""}</span>;
  if (s.status === "idle") return <span className="chip idle"><i className="dot" />Idle</span>;
  if (s.status === "failed") return <span className="chip failed"><i className="dot" />Failed</span>;
  if (s.status === "interrupted") return <span className="chip failed"><i className="dot" />Interrupted</span>;
  return <span className="chip ended"><i className="dot" />Ended</span>;
}

export const Kbd = ({ children }: { children: string }) => <kbd>{children}</kbd>;
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "No priority" };

/** Logo D: the atom-o icon (same drawing as src/app/icon.svg). */
export function AtomO({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Xenon">
      <title>xenon</title>
      <rect width="32" height="32" rx="7" fill="#0F1B33" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#60A5FA" strokeWidth="3" />
      <circle cx="21" cy="11" r="2.5" fill="#F5A524" />
    </svg>
  );
}
