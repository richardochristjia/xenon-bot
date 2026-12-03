// usage: node .harness/screenshot.mjs <name> [path-or-url]   (needs a running start.mjs)
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./driver.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [name, target = "/sessions"] = process.argv.slice(2);
if (!name) { console.error("usage: screenshot.mjs <name> [url]"); process.exit(2); }
const { url } = JSON.parse(readFileSync(join(here, ".state.json"), "utf8"));
mkdirSync(join(here, "out"), { recursive: true });
const d = await open({ baseURL: url });
await d.login();
await d.page.goto(target);
await d.page.waitForLoadState("networkidle");
const file = join(here, "out", `${name}.png`);
await d.page.screenshot({ path: file, fullPage: true });
await d.close();
console.log(file);
process.exit(d.leaked.length ? 1 : 0);
