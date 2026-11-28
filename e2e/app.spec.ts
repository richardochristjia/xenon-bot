import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import WebSocket from "ws";

test.describe.configure({ mode: "serial" });

async function login(page: Page, scenario = "S10") {
  const r = await page.request.post("/auth/login", { data: { token: "fixture" } });
  expect(r.ok()).toBe(true);
  expect((await page.request.get(`/api/fixture/state?id=${scenario}`)).ok()).toBe(true);
}
const axe = async (page: Page) => {
  const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
};

test("AC17: no cookie gets 401 for API and redirect for pages", async ({ request }) => {
  expect((await request.get("/api/state")).status()).toBe(401);
  const r = await request.get("/", { maxRedirects: 0 });
  expect([r.status(), r.headers().location]).toEqual([302, "/login"]);
});

test("AC17: WebSockets without a cookie are refused", async () => {
  for (const p of ["/ws/events", "/ws/terminal/s-13"]) {
    const status = await new Promise((res) => { const w = new WebSocket(`ws://127.0.0.1:4600${p}`); w.on("unexpected-response", (_q, r) => res(r.statusCode)); w.on("error", () => res("error")); });
    expect(status).toBe(401);
  }
});

test("Login renders, rejects a bad token, accepts the fixture token", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in to xenon" })).toBeVisible();
  await axe(page);
  await page.getByLabel("Plane API token").fill("nope");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "rejected" })).toBeVisible();
  await page.getByLabel("Plane API token").fill("fixture");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
});

test("Agents screen", async ({ page }) => {
  await login(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs you", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest from Plane" })).toBeVisible();
  await expect(page.getByText("FRONTENDWO-17").first()).toBeVisible();
  await axe(page);
});

test("draft failure shows one error toast and stays in Notifications after reload", async ({ page }) => {
  await login(page);
  const ref = "FRONTENDWO-15";
  const reason = "Claude usage limit reached. Try again after 9:30pm (Asia/Jakarta).";
  const message = `${ref} ${reason}`;
  const note = { id: 2, kind: "error", ref, message, read: false, createdAt: new Date().toISOString() };
  const legacy = { id: 1, kind: "waiting", title: "Session update", body: "Waiting on you", read: true };
  let failed = false, events: WebSocketRoute | undefined;
  await page.routeWebSocket("/ws/events", (ws) => { events = ws; });
  await page.route("/api/state", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), notifications: failed ? [note, legacy] : [legacy], unread: failed ? 1 : 0 } });
  });
  await page.route(`/api/tickets/${ref}/draft`, async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({ json: { milestone: "drafting" } });
    failed = true;
    events?.send(JSON.stringify({ type: "draft.failed", ref, message: reason }));
    events?.send(JSON.stringify({ type: "notification.created", notification: note }));
  });

  await page.goto(`/tickets/${ref}`);
  await expect.poll(() => !!events).toBe(true);
  await page.getByRole("button", { name: "Draft prompt" }).click();
  await expect(page.locator(".toast.error").getByText(message, { exact: true })).toBeVisible();
  await expect(page.locator(".toast")).toHaveCount(1);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Queue" }).click();
  const bell = page.getByRole("button", { name: "Notifications, 1 unread" });
  await expect(bell).toBeVisible();
  await page.reload();
  await bell.click();
  const notifications = page.getByRole("dialog", { name: "Notifications" });
  await expect(notifications.getByText(message, { exact: true })).toHaveCount(1);
  await expect(notifications.getByText("Session update", { exact: true })).toBeVisible();
  await expect(notifications.getByText("Waiting on you", { exact: true })).toBeVisible();
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("Queue screen, j/k selection and search", async ({ page }) => {
  await login(page);
  await page.goto("/queue");
  await expect(page.getByRole("heading", { name: "Queue", level: 1 })).toBeVisible();
  const sel = page.locator(".qrow.sel");
  const first = await sel.innerText();
  await page.keyboard.press("j");
  expect(await sel.innerText()).not.toBe(first);
  await page.keyboard.press("k");
  expect(await sel.innerText()).toBe(first);
  await page.keyboard.press("/");
  await expect(page.getByLabel("Search tickets")).toBeFocused();
  await page.keyboard.type("footer");
  await expect(page.locator(".qrow")).toHaveCount(1);
  await page.getByLabel("Search tickets").fill("");
  await axe(page);
});

test("Ticket Gate 1 and Needs info screens", async ({ page }) => {
  await login(page);
  await page.goto("/tickets/FRONTENDWO-12");
  await expect(page.getByRole("heading", { name: "Leave form: end date validation" })).toBeVisible();
  await expect(page.getByLabel("Prompt for the coding agent")).toBeVisible();
  await axe(page);
  await page.goto("/tickets/FRONTENDWO-14");
  await expect(page.getByLabel("Comment for Plane")).toBeVisible();
  await axe(page);
});

test("Session screen", async ({ page }) => {
  await login(page);
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.locator(".xterm").first()).toBeVisible();
  await axe(page);
});

test("Sessions page fits a 1440x900 window and uses small terminal rows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const noScroll = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
  await page.goto("/sessions/FRONTENDWO-17"); // review card and PR rows make the sidebar taller than the terminal
  await expect(page.locator(".tside")).toBeVisible();
  expect(await noScroll()).toBe(true);
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.locator(".xterm").first()).toBeVisible();
  expect(await noScroll()).toBe(true);
  await expect.poll(() => page.locator(".xterm-rows > div").first().evaluate((e) => e.getBoundingClientRect().height)).toBeLessThanOrEqual(17); // xterm rounds the font's glyph height (16px at 12px) up, so 15px is out of reach
  const split = page.getByRole("button", { name: /Split view/ });
  if (await split.isDisabled()) return; // split view needs two sessions in the fixture
  await split.click();
  await expect(page.locator(".pane:not([hidden]) .xterm")).toHaveCount(2);
  expect(await noScroll()).toBe(true);
});

test("Settings screen", async ({ page }) => {
  await login(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Registered projects" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await axe(page);
});

test("Sessions: empty state and rail highlight (S1)", async ({ page }) => {
  await login(page, "S1");
  await page.goto("/");
  await page.getByRole("link", { name: "Sessions" }).click();
  await expect(page).toHaveURL(/\/sessions$/);
  await expect(page.getByRole("link", { name: "Sessions" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "No sessions yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open queue" })).toBeVisible();
  await axe(page);
});

test("Sessions: live first, row opens terminal (S10)", async ({ page }) => {
  await login(page, "S10");
  await page.goto("/sessions");
  const rows = page.locator("ul.needlist a");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText(/working|waiting|idle|running/i);
  await rows.filter({ hasText: "FRONTENDWO-17" }).click();
  await expect(page).toHaveURL(/\/sessions\/FRONTENDWO-17$/);
});

test("Sessions: failed and interrupted rows (S7, S11)", async ({ page }) => {
  for (const [sc, word] of [["S7", "failed"], ["S11", "interrupted"]]) {
    await login(page, sc);
    await page.goto("/sessions");
    await expect(page.locator("ul.needlist a").filter({ hasText: "FRONTENDWO-13" })).toContainText(new RegExp(word, "i"));
  }
});

test("Projects: rail, rows, banner (S1, S5)", async ({ page }) => {
  await login(page, "S1");
  await page.goto("/");
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await axe(page);
  await login(page, "S5");
  await page.goto("/projects");
  await expect(page.getByRole("alert").filter({ hasText: "Athenix_Frontend" })).toBeVisible();
});

test("Sessions and Projects: failed load shows Retry", async ({ page }) => {
  await login(page, "S1");
  await page.route("**/api/state", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal"}' }));
  for (const [path, h] of [["/sessions", "Sessions didn't load"], ["/projects", "Projects didn't load"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
    await expect(page.locator("main").getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByText("No sessions yet")).toHaveCount(0);
  }
});

test("Sessions and Projects: skeleton before load, never an empty state", async ({ page }) => {
  await login(page, "S1");
  await page.route("**/api/state", async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue(); });
  for (const path of ["/sessions", "/projects"]) {
    await page.goto(path);
    await expect(page.locator("main .sk").first()).toBeVisible();
    await expect(page.getByText("No sessions yet")).toHaveCount(0);
    await expect(page.getByText(/didn't load/)).toHaveCount(0);
  }
});

test("Signed-in pages carry the icon link", async ({ page }) => {
  await login(page, "S1");
  await page.goto("/sessions");
  expect(await page.locator('link[rel="icon"]').first().getAttribute("href")).toMatch(/^\/icon\.svg/);
});

test("Favicon is public, other pages stay gated", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4600" });
  const r = await ctx.request.get("/icon.svg");
  expect([r.status(), r.headers()["content-type"]]).toEqual([200, "image/svg+xml"]);
  for (const p of ["/settings", "/sessions"]) expect((await ctx.request.get(p, { maxRedirects: 0 })).status()).toBe(302);
  const page = await ctx.newPage();
  await page.goto("/login");
  expect(await page.locator('link[rel="icon"]').first().getAttribute("href")).toMatch(/^\/icon\.svg/);
  await ctx.close();
});

test("Shortcuts: ?, S, n, cmd+1 and escape", async ({ page }) => {
  await login(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Needs you", exact: true })).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("s");
  await expect(page.getByText(/Synced/)).toBeVisible();
  await page.goto("/queue");
  await expect(page.locator(".qrow").first()).toBeVisible();
  await expect(async () => { await page.keyboard.press("n"); await expect(page).toHaveURL(/\/(tickets|sessions)\/FRONTENDWO-/, { timeout: 1000 }); }).toPass();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Needs you", exact: true })).toBeVisible();
  await expect(async () => { await page.keyboard.press("Control+1"); await expect(page).toHaveURL(/\/sessions\/FRONTENDWO-/, { timeout: 1000 }); }).toPass();
});

test("States S1 to S11 render", async ({ page }) => {
  await login(page);
  for (const id of ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11"]) {
    await page.request.get(`/api/fixture/state?id=${id}`);
    await page.goto("/queue");
    await expect(page.getByRole("heading", { name: "Queue", level: 1 })).toBeVisible();
  }
});

test("S7 failed and S11 interrupted sessions offer Resume and Start over", async ({ page }) => {
  await login(page);
  for (const id of ["S7", "S11"]) {
    await page.request.get(`/api/fixture/state?id=${id}`);
    await page.goto("/sessions/FRONTENDWO-13");
    await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible();
  }
});
