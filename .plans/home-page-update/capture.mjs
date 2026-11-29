import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";

const [folder, baseURL] = process.argv.slice(2);
await mkdir(folder, { recursive: true });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  for (const response of [await page.request.post("/auth/login", { data: { token: "fixture" } }), await page.request.get("/api/fixture/state?id=S12")]) {
    if (!response.ok()) throw new Error(`Fixture request failed: ${response.status()} ${response.url()}`);
  }
  await page.goto("/");
  await page.locator(".home-ticket").first().waitFor();
  const html = await page.evaluate(async () => {
    const clone = document.documentElement.cloneNode(true);
    clone.querySelectorAll('script, link[rel="preload"], link[rel="modulepreload"]').forEach((el) => el.remove());
    await Promise.all([...clone.querySelectorAll('link[rel="stylesheet"]')].map(async (link) => {
      const response = await fetch(new URL(link.getAttribute("href"), location.href));
      if (!response.ok) throw new Error(`Fixture CSS failed: ${response.status}`);
      const style = document.createElement("style");
      style.textContent = await response.text();
      link.replaceWith(style);
    }));
    return `<!doctype html>${clone.outerHTML}`;
  });
  await writeFile(`${folder}/fixture.html`, html);
  for (const [width, height] of [[1440, 900], [1280, 1200], [1140, 900], [1024, 900], [820, 900], [768, 900], [390, 844], [320, 720], [1440, 800], [1440, 840], [1440, 1200], [1440, 720]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const locked = await page.locator(".home-shell").evaluate((el) => !!el.querySelector(".home-page[data-split]") && matchMedia("(min-width: 1140px) and (min-height: 800px)").matches);
    await page.screenshot({ path: `${folder}/${width}x${height}.png`, fullPage: !locked, animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const needs = page.getByRole("tab", { name: /Needs you/ });
  if (await needs.count()) {
    await needs.click();
    await page.screenshot({ path: `${folder}/needs-you.png`, animations: "disabled" });
  }
  await page.getByRole("button", { name: /^Neon, Waiting on you/ }).click();
  await page.screenshot({ path: `${folder}/peek.png`, fullPage: true, animations: "disabled" });
} finally { await browser.close(); }
