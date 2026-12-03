// Playwright driver: aborts every non-localhost request. `blocked` lists the attempts (the app links Google Fonts, so expect some);
// `leaked` lists any that completed anyway. Callers exit non-zero on `leaked`.
import { chromium } from "@playwright/test";

export const isLocal = (url) => {
  try { const u = new URL(url); return ["localhost", "127.0.0.1"].includes(u.hostname) || ["data:", "blob:", "about:"].includes(u.protocol); }
  catch { return false; }
};

export async function open({ baseURL, video } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL, ...(video ? { recordVideo: { dir: video } } : {}) });
  const blocked = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (isLocal(url)) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const leaked = [];
  context.on("requestfinished", (r) => { if (!isLocal(r.url())) leaked.push(r.url()); });
  const page = await context.newPage();
  // the server refuses a foreign Origin, so log in with the same host the app is served on
  const login = async (token = "fixture", scenario) => {
    const r = await page.request.post("/auth/login", { data: { token } });
    if (!r.ok()) throw new Error(`login failed: ${r.status()}`);
    if (scenario) await page.request.get(`/api/fixture/state?id=${scenario}`);
  };
  return { browser, context, page, blocked, leaked, login, close: () => browser.close() };
}
