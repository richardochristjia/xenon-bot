export type GKind = "lead" | "agent" | "tool" | "you";
export type GState = "working" | "done" | "failed" | "waiting" | "idle";
export interface GNode {
  id: string;            // "lead", "you", bare agent hex, or tool key ("Bash", "mcp__plane")
  kind: GKind; label: string; parent?: string;   // agents: parent agent id ("lead" for top level)
  agentType?: string; model?: string; skill?: string;  // agents
  caller?: string;       // tools: latest caller id
  state: GState; calls: number; failed: number;
  first?: string; last?: string; stoppedAt?: string; // ISO times
  home?: string;         // client only: the agent a tool is drawn beside
  nested?: number; nestedCalls?: number; // client only: ended view folding
}
export interface GCall { id: string; from: string; tool: string; label: string; at: string; endAt?: string; ok?: boolean }
export interface Graph { gone?: boolean; live: boolean; nodes: GNode[]; calls: GCall[] } // calls: newest 200, oldest first
export type GEvent =
  | { k: "call"; call: GCall }
  | { k: "done"; id: string; ok: boolean; at: string }
  | { k: "spawn"; node: GNode; at: string }
  | { k: "stop"; id: string; at: string }
  | { k: "parent"; id: string; parent: string };

/** The tool node a call belongs to: `mcp__<server>__<tool>` groups per server, anything else is its own node. */
export function toolKey(name: string): { key: string; label: string } {
  const m = name.match(/^mcp__(.+?)__/);
  return m ? { key: `mcp__${m[1]}`, label: m[1] } : { key: name, label: name };
}
