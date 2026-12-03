// usage: node .harness/video.mjs <name> <script.mjs>   (needs a running start.mjs)
// The script default-exports async ({ page, login }) => {...}; its actions are recorded to .harness/out/<name>.webm.
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { open } from "./driver.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [name, script] = process.argv.slice(2);
if (!name || !script) { console.error("usage: video.mjs <name> <script.mjs>"); process.exit(2); }
const { url } = JSON.parse(readFileSync(join(here, ".state.json"), "utf8"));
const out = join(here, "out");
mkdirSync(out, { recursive: true });
const d = await open({ baseURL: url, video: out });
const video = d.page.video();
await (await import(pathToFileURL(resolve(script)))).default({ page: d.page, login: d.login });
await d.close();
const file = join(out, `${name}.webm`);
renameSync(await video.path(), file);
console.log(file);
process.exit(d.leaked.length ? 1 : 0);
