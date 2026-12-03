import type { NextConfig } from "next";

// Type checking is `npm run lint` (tsc 7); Next 16.2 can only drive the TS 5/6 JS API.
// XENON_NEXT_DIR gives test and fixture servers their own build folder, so they never share `.next/dev/lock` with a running dev server.
const config: NextConfig = { distDir: process.env.XENON_NEXT_DIR || ".next", typescript: { ignoreBuildErrors: true } };
export default config;
