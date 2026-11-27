import type { NextConfig } from "next";

// Type checking is `npm run lint` (tsc 7); Next 16.2 can only drive the TS 5/6 JS API.
const config: NextConfig = { typescript: { ignoreBuildErrors: true } };
export default config;
