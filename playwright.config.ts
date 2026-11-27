import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  webServer: {
    command: "XENON_FIXTURE=1 npm run dev",
    url: "http://127.0.0.1:4600/login",
    reuseExistingServer: true,
  },
  use: { baseURL: "http://127.0.0.1:4600" },
});
