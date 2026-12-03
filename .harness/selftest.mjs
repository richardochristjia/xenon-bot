// start -> load /login through the driver -> assert nothing left localhost -> stop. Exit 0 means the fixture works.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./driver.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const run = (f) => execFileSync("node", [join(here, f)], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
let code = 1;
try {
  const url = run("start.mjs");
  const d = await open({ baseURL: url });
  try {
    await d.page.goto("/login");
    await d.page.getByRole("heading", { name: "Sign in", level: 2 }).waitFor({ timeout: 30_000 });
    await d.login("fixture", "S1");
    await d.page.goto("/sessions");
    await d.page.waitForLoadState("networkidle");
    if (new URL(d.page.url()).pathname === "/login") throw new Error("fixture login did not stick");
    if (d.leaked.length) throw new Error(`requests left localhost: ${d.leaked.join(", ")}`);
    console.log(`selftest ok: ${url}, 0 requests left localhost, ${d.blocked.length} external requests blocked`);
    code = 0;
  } finally { await d.close(); }
} catch (e) {
  console.error(`selftest failed: ${e.message}`);
} finally {
  try { run("stop.mjs"); } catch { /* nothing to stop */ }
}
process.exit(code);
