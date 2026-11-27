import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("AC19: non-loopback bind without an owner exits non-zero naming the missing config", () => {
  const cfg = { ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), host: "0.0.0.0", owner: {} };
  const file = join(mkdtempSync(join(tmpdir(), "xenon-bind-")), "c.json");
  writeFileSync(file, JSON.stringify(cfg));
  const r = spawnSync("npx", ["tsx", "server.ts"], { encoding: "utf8", env: { ...process.env, XENON_CONFIG: file, XENON_FIXTURE: "" }, timeout: 25000 });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/no login configured \(owner\.planeUserId\)/);
});
