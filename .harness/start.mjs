// Starts the app in fixture mode on its own port and build folder, next to the owner's dev server.
import { spawn } from "node:child_process";
import { mkdtempSync, openSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const port = Number(process.env.XENON_HARNESS_PORT || 4612);
const url = `http://localhost:${port}`;

if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) {
  console.error(`port ${port} is already in use; run stop.mjs or set XENON_HARNESS_PORT`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), "xenon-harness-"));
const config = join(tmp, "config.json");
// fake data: the app's own fixture mode, with the example config pinned to our port (publicUrl must equal the browser's origin)
writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(join(root, "xenon.config.example.json"), "utf8")), port, publicUrl: url }));
const log = openSync(join(tmp, "server.log"), "w");
const child = spawn("npm", ["run", "dev"], {
  cwd: root, detached: true, stdio: ["ignore", log, log],
  env: { ...process.env, XENON_FIXTURE: "1", XENON_CONFIG: config, XENON_NEXT_DIR: ".next-harness", NEXT_TELEMETRY_DISABLED: "1" },
});
child.unref();
writeFileSync(join(here, ".state.json"), JSON.stringify({ pid: child.pid, tmp, url }));

for (let i = 0; i < 180; i++) {
  if (readFileSync(join(tmp, "server.log"), "utf8").includes("listening")) { console.log(url); process.exit(0); }
  try { process.kill(child.pid, 0); } catch { break; }
  await new Promise((r) => setTimeout(r, 500));
}
console.error(`server did not start; log: ${join(tmp, "server.log")}`);
process.exit(1);
