import { defineConfig } from "vitest/config";

// git and node-stub spawns are slow when files run in parallel
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000 } });
