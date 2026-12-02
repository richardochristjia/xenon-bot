import { describe, expect, it } from "vitest";
import { layout, type WStep } from "../src/lib/workflow-layout.ts";

const s = (id: string, lane: WStep["lane"], status: WStep["status"], kind: WStep["kind"] = "task"): WStep => ({ id, lane, kind, label: id, status });

describe("layout", () => {
  const steps = [s("a", "you", "done", "start"), s("b", "session", "done"), s("c", "session", "done", "gate"), s("d", "runner", "active"), s("e", "runner", "queued")];
  const r = layout(steps);

  it("gives one column per step and a canvas size", () => {
    expect(r.boxes.map((b) => b.x)).toEqual([24, 138, 268, 386, 510]);
    expect(r.width).toBe(28 + 5 * 124);
    expect(r.height).toBe(200);
    expect(r.boxes[3].y + r.boxes[3].h / 2).toBe(125);
  });

  it("draws rounded elbows across lanes and straight lines within one", () => {
    expect(r.edges).toHaveLength(4);
    expect(r.edges[0].d).toContain("Q");
    expect(r.edges[1].d).not.toContain("Q");
    expect(r.edges[2].d).toContain("Q");
    expect(r.edges[3].d).not.toContain("Q");
    expect(r.edges[2].head).toMatch(/^M .* Z$/);
  });

  it("states follow the target step", () => {
    expect(r.edges.map((e) => e.state)).toEqual(["done", "done", "live", "next"]);
    expect(layout([s("a", "you", "done"), s("b", "runner", "waiting")]).edges[0].state).toBe("live");
  });

  it("handles no steps", () => {
    expect(layout([]).edges).toEqual([]);
  });
});
