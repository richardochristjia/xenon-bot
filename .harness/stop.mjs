// Stops only what start.mjs started and removes its temp folder.
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), ".state.json");
let s;
try { s = JSON.parse(readFileSync(file, "utf8")); } catch { process.exit(0); }
try { process.kill(-s.pid, "SIGTERM"); } catch { /* already gone */ }
rmSync(s.tmp, { recursive: true, force: true });
rmSync(file, { force: true });
