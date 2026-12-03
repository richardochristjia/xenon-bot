import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.XENON_E2E_PORT || 4611);
const publicUrl = `http://localhost:${port}`; // baseURL must equal publicUrl: the server refuses a foreign Origin
const config = join(mkdtempSync(join(tmpdir(), "xenon-e2e-")), "c.json");
writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync("xenon.config.example.json", "utf8")), port, publicUrl }));
const production = process.env.XENON_E2E_PRODUCTION === "1";

export default defineConfig({
  testDir: "e2e",
  webServer: {
    command: production ? "npm run build && npm run start" : "npm run dev",
    env: { XENON_FIXTURE: "1", XENON_CONFIG: config, XENON_NEXT_DIR: ".next-e2e", NEXT_TELEMETRY_DISABLED: "1" },
    url: `http://127.0.0.1:${port}/login`,
    reuseExistingServer: false,
    timeout: 300_000, // covers the production build
  },
  use: { baseURL: publicUrl },
});
