import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";

export type Shoot = (url: string, file: string) => Promise<void>;

/** Playwright is imported lazily so servers without a browser still start. */
const playwrightShoot: Shoot = async (url, file) => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(url, { waitUntil: "load", timeout: 15_000 });
    await page.screenshot({ path: file });
  } finally { await browser.close(); }
};

/** The Lavish server is local to the host; the owner opens it through the public (login-protected) URL. */
export function publicUrl(cfg: Config, url: string): string {
  const local = cfg.lavish.localUrl.replace(/\/$/, "");
  return url.startsWith(local) ? cfg.lavish.publicUrl.replace(/\/$/, "") + url.slice(local.length) : url;
}

export class Thumbnailer {
  constructor(private dataDir: string, private shoot: Shoot = playwrightShoot) {}

  /** Returns the app-relative PNG URL, or null when the screenshot failed (review still opens). */
  async take(sid: string, localUrl: string): Promise<string | null> {
    const dir = join(this.dataDir, "thumbs");
    mkdirSync(dir, { recursive: true });
    try { await this.shoot(localUrl, join(dir, `${sid}.png`)); } catch { return null; }
    return `/api/thumbs/${sid}.png`;
  }
}
