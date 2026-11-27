#!/usr/bin/env -S npx tsx
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { doctor, format } from "../src/server/doctor.ts";

try { process.loadEnvFile(); } catch { /* no .env */ }
if (process.argv[2] !== "doctor") { console.error("usage: xenon doctor"); process.exit(2); }
const path = resolve(process.env.XENON_CONFIG ?? "xenon.config.json");
let raw: unknown;
try { raw = JSON.parse(readFileSync(path, "utf8")); }
catch (e) { console.log(`FAIL config valid: cannot read ${path}: ${(e as Error).message}; copy xenon.config.example.json`); process.exit(1); }
const checks = await doctor(raw);
console.log(format(checks));
process.exit(checks.every((c) => c.ok) ? 0 : 1);
