import type { Milestone } from "@/lib/domain";
import { MILESTONE } from "./ui";

const ORDER: Milestone[] = ["new", "drafting", "prompt_ready", "planning", "plan_ready", "shipping", "pr_open", "done"];

/** Vertical milestone list. shortcut: no per-milestone timestamps, the API keeps no history. */
export function Timeline({ milestone }: { milestone: Milestone }) {
  const cur = milestone === "needs_info" ? 1 : milestone === "failed" ? 3 : ORDER.indexOf(milestone);
  return (
    <ol className="timeline">
      {ORDER.map((m, i) => (
        <li key={m} className={i < cur ? "done" : i === cur ? `cur ${milestone === "failed" ? "failure" : MILESTONE[m].tone}` : ""} aria-current={i === cur ? "step" : undefined}>
          <i />{i === 1 && milestone === "needs_info" ? "Needs info" : MILESTONE[m].label}
        </li>
      ))}
    </ol>
  );
}

export const Skeleton = ({ w = "100%", h = 12 }: { w?: string | number; h?: number }) => <span className="sk" style={{ width: w, height: h, display: "block" }} aria-hidden="true" />;

/** Plane HTML to plain text: tags dropped, never injected as markup. */
export function plain(html?: string | null): string {
  return (html ?? "").replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
}
