import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  webServer: {
    command: process.env.XENON_E2E_PRODUCTION === "1" ? "npm run start" : "npm run dev",
    env: { XENON_FIXTURE: "1", XENON_CONFIG: "xenon.config.example.json", NEXT_TELEMETRY_DISABLED: "1" },
    url: "http://127.0.0.1:4600/login",
    reuseExistingServer: false,
  },
  use: { baseURL: "http://localhost:4600" }, // must match publicUrl: the server refuses a foreign Origin
});
