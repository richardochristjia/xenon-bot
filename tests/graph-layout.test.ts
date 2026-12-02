import { describe, expect, it } from "vitest";
import { applyEvent, layout, route, visible, type GCall, type GNode, type Graph } from "../src/lib/graph-layout.ts";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const iso = (s: number) => new Date(T0 + s * 1000).toISOString();
const n = (o: Partial<GNode> & Pick<GNode, "id" | "kind">): GNode => ({ label: o.id, state: "idle", calls: 0, failed: 0, ...o });
const lead = n({ id: "lead", kind: "lead", state: "working" }), you = n({ id: "you", kind: "you" });
const agent = (id: string, parent = "lead", o: Partial<GNode> = {}) => n({ id, kind: "agent", parent, state: "working", first: iso(0), ...o });
const tool = (id: string, caller: string, last = 0) => n({ id, kind: "tool", caller, calls: 1, last: iso(last), state: "idle" });
const call = (id: string, from: string, t: string, at: number): GCall => ({ id, from, tool: t, label: t, at: iso(at) });
const G = (nodes: GNode[], calls: GCall[] = [], live = true): Graph => ({ live, nodes, calls });

const overlaps = (boxes: ReturnType<typeof layout>["boxes"]) => {
  const b = Object.values(boxes);
  return b.some((p, i) => b.slice(i + 1).some((q) => p.x < q.x + q.w - 0.01 && q.x < p.x + p.w - 0.01 && p.y < q.y + q.h - 0.01 && q.y < p.y + p.h - 0.01));
};

describe("layout (case 12)", () => {
  const frames: Record<string, GNode[]> = {
    alone: [lead],
    fanout: [lead, you, agent("run"), ...["a", "b", "c", "d"].map((i) => agent(i, "run")), tool("Bash", "a"), tool("Read", "b")],
    tools: [lead, ...["Bash", "Read", "Edit", "Write", "Grep", "Glob", "Skill", "WebFetch", "mcp__plane", "Task"].map((t) => tool(t, "lead"))],
  };
  for (const [name, nodes] of Object.entries(frames)) for (const [W, H, narrow] of [[986, 760, false], [520, 680, true]] as const) {
    it(`${name} at ${W}x${H} has no overlapping boxes`, () => {
      const { boxes, scale } = layout(nodes, W, H, { narrow });
      expect(Object.keys(boxes).sort()).toEqual(nodes.map((x) => x.id).sort());
      expect(overlaps(boxes)).toBe(false);
      expect(scale).toBeGreaterThanOrEqual(0.6);
      expect(scale).toBeLessThanOrEqual(1);
    });
  }
  it("puts the lead alone in the middle and routes with a fixed M L Q L shape", () => {
    const { boxes } = layout([lead], 986, 760);
    expect(boxes.lead.cx).toBeCloseTo(493);
    for (const d of [route({ x: 0, y: 0 }, { x: 100, y: 40 }), route({ x: 0, y: 0 }, { x: 20, y: 90 }), route({ x: 0, y: 0 }, { x: 100, y: 0 })])
      expect(d.replace(/[-\d.]+/g, "n").replace(/\s+/g, " ")).toBe("M n n L n n Q n n n n L n n");
  });
});

describe("idle, re-homing and folding (case 13)", () => {
  const ids = (g: Graph, now: number, live = true) => visible(g, T0 + now * 1000, live).map((x) => x.id).sort();
  it("drops a tool after 60 s idle", () => {
    const g = G([lead, tool("Bash", "lead", 0)]);
    expect(ids(g, 59)).toContain("Bash");
    expect(ids(g, 61)).not.toContain("Bash");
  });
  it("drops a finished subagent after 30 s and its tool with it", () => {
    const g = G([lead, agent("a", "lead", { state: "done", stoppedAt: iso(0) }), tool("Read", "a", 5)]);
    expect(ids(g, 29)).toEqual(["Read", "a", "lead"]);
    expect(ids(g, 31)).toEqual(["lead"]);
  });
  it("moves a tool to a new caller only after the old one is quiet for 3 s", () => {
    const g = G([lead, agent("a"), agent("b"), tool("Bash", "b", 11)], [call("1", "a", "Bash", 10), call("2", "b", "Bash", 11)]);
    const home = (now: number) => visible(g, T0 + now * 1000, true).find((x) => x.id === "Bash")!.home;
    expect(home(12)).toBe("a");
    expect(home(13.5)).toBe("b");
  });
  it("folds deeper agents into their direct subagent when ended", () => {
    const g = G([lead, agent("run"), agent("s1", "run", { calls: 5 }), agent("s2", "s1", { calls: 7 }), tool("Bash", "s2")], [call("1", "s2", "Bash", 1)], false);
    const v = visible(g, T0 + 9e6, false), run = v.find((x) => x.id === "run")!;
    expect(v.map((x) => x.id).sort()).toEqual(["Bash", "lead", "run"]);
    expect(run).toMatchObject({ nested: 2, nestedCalls: 12 });
    expect(v.find((x) => x.id === "Bash")!.home).toBe("run");
  });
});

describe("applyEvent (case 14)", () => {
  it("does not count a call twice when its id is already in the snapshot", () => {
    const c = call("t1", "lead", "Bash", 1), g = G([lead, tool("Bash", "lead", 1)], [c]);
    expect(applyEvent(g, { k: "call", call: c }, T0)).toBe(g);
    const g2 = applyEvent(g, { k: "call", call: call("t2", "lead", "Bash", 2) }, T0);
    expect(g2.nodes.find((x) => x.id === "Bash")!.calls).toBe(2);
    expect(g2.calls).toHaveLength(2);
    expect(g.calls).toHaveLength(1);
  });
  it("adds a tool node, marks failures once and handles spawn, stop and parent", () => {
    let g = applyEvent(G([lead]), { k: "call", call: call("t1", "lead", "mcp__plane__list", 1) }, T0);
    expect(g.nodes.find((x) => x.id === "mcp__plane")).toMatchObject({ kind: "tool", label: "plane", calls: 1, caller: "lead" });
    g = applyEvent(g, { k: "done", id: "t1", ok: false, at: iso(2) }, T0);
    g = applyEvent(g, { k: "done", id: "t1", ok: false, at: iso(2) }, T0);
    expect(g.nodes.find((x) => x.id === "mcp__plane")).toMatchObject({ failed: 1, state: "failed" });
    g = applyEvent(g, { k: "spawn", node: agent("a"), at: iso(3) }, T0);
    g = applyEvent(g, { k: "spawn", node: agent("a", "x"), at: iso(3) }, T0);
    expect(g.nodes.filter((x) => x.id === "a")).toHaveLength(1);
    g = applyEvent(g, { k: "parent", id: "a", parent: "b" }, T0);
    g = applyEvent(g, { k: "stop", id: "a", at: iso(4) }, T0);
    expect(g.nodes.find((x) => x.id === "a")).toMatchObject({ parent: "b", state: "done", stoppedAt: iso(4) });
  });
  it("keeps the newest 200 calls", () => {
    let g = G([lead]);
    for (let i = 0; i < 205; i++) g = applyEvent(g, { k: "call", call: call(`c${i}`, "lead", "Bash", i) }, T0);
    expect(g.calls).toHaveLength(200);
    expect(g.calls[0].id).toBe("c5");
  });
});
