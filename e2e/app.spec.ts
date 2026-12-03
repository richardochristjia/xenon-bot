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
  expect((await request.post("/api/tickets/FRONTENDWO-15/seen")).status()).toBe(401);
  const r = await request.get("/", { maxRedirects: 0 });
  expect([r.status(), r.headers().location]).toEqual([302, "/login"]);
});

test("AC17: WebSockets without a cookie are refused", async ({ baseURL }) => {
  for (const p of ["/ws/events", "/ws/terminal/s-13"]) {
    const url = new URL(p, baseURL);
    url.protocol = "ws:";
    const status = await new Promise((res) => { const w = new WebSocket(url); w.on("unexpected-response", (_q, r) => res(r.statusCode)); w.on("error", () => res("error")); });
    expect(status).toBe(401);
  }
});

test("Login renders, rejects a bad token, accepts the fixture token", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in", level: 2 })).toBeVisible();
  await axe(page);
  await page.getByLabel("Plane API token").fill("nope");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "rejected" })).toBeVisible();
  await page.getByLabel("Plane API token").fill("fixture");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
});

async function loginAs(page: Page, token: string, scenario: string) {
  await login(page, scenario); // viewers may not switch the fixture scenario, so the owner does it first
  if (token !== "fixture") expect((await page.request.post("/auth/login", { data: { token } })).ok()).toBe(true);
}

test("Viewer sees the pages with no action controls and a Viewer badge", async ({ page, playwright, baseURL }) => {
  await loginAs(page, "fixture-viewer", "S10");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expect(page.locator(".viewer-badge")).toHaveText("Viewer");
  await expect(page.locator(".logo svg[aria-label=Xenon]")).toBeVisible();
  expect((await page.request.get("/icon.svg")).ok()).toBe(true);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  for (const name of [/^Sync/, /^Draft/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  await axe(page);
  await page.goto("/tickets/FRONTENDWO-14");
  await expect(page.getByRole("heading", { name: "FRONTENDWO-14", level: 1 })).toBeVisible();
  for (const name of ["Draft prompt", "Redraft", "Skip", "Comment", "Approve", "Reset"]) await expect(page.getByRole("button", { name: new RegExp(`^${name}`) })).toHaveCount(0);
  await axe(page);
  await page.goto("/queue");
  await expect(page.getByRole("heading", { name: "Queue", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sync/ })).toHaveCount(0);
  const owner = await playwright.request.newContext({ baseURL });
  await owner.post("/auth/login", { data: { token: "fixture" } });
  expect((await owner.get("/api/fixture/state?id=S7")).ok()).toBe(true);
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.locator(".viewer-badge")).toBeVisible();
  for (const name of ["Resume", "Start over", "Retarget"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  await axe(page);
  expect((await page.request.get("/api/audit")).status()).toBe(403);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/$/);
});

test("Owner keeps the action controls and has no Viewer badge", async ({ page }) => {
  await loginAs(page, "fixture", "S7");
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await expect(page.locator(".viewer-badge")).toHaveCount(0);
});

test("Login page: two panels at 1440px, stacked at 390px, no horizontal scroll, axe clean", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Watch the crew work through Frontend Work.", level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator(".wordmark > span")).toHaveText("xenon");
    await expect(page.locator(".wordmark svg")).toBeVisible();
    const [l, r] = await Promise.all(["loginleft", "loginright"].map((c) => page.locator(`.${c}`).boundingBox()));
    if (width > 800) expect(r!.x).toBeGreaterThanOrEqual(l!.x + l!.width - 1);
    else expect(r!.y).toBeGreaterThanOrEqual(l!.y + l!.height - 1);
    await axe(page);
  }
});

test("Login errors show their own message and token errors set aria-invalid", async ({ page }) => {
  await page.goto("/login");
  const token = page.getByLabel("Plane API token");
  const alert = page.locator("#loginerr");
  await token.fill("nope");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-pressed", "true");
  await expect(token).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alert).toContainText("Plane rejected that token.");
  await expect(token).toHaveAttribute("aria-invalid", "true");
  await token.fill("fixture-outsider");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alert).toContainText("This account isn't in Frontend Work.");
  await expect(token).toHaveAttribute("aria-invalid", "true");
  await axe(page);
  for (const [error, text] of [["rate_limited", "Too many attempts."], ["plane_unreachable", "Couldn't reach Plane."]]) {
    await page.route("/auth/login", (route) => route.fulfill({ status: error === "rate_limited" ? 429 : 502, json: { error } }));
    await token.fill("x");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(alert).toContainText(text);
    await expect(token).toHaveAttribute("aria-invalid", "false");
    await page.unroute("/auth/login");
    await page.reload();
  }
  await page.getByText("Where do I get a token?").click();
  await expect(page.getByText("Profile settings")).toBeVisible();
});

test("Removed notice shows on /login?reason=removed only", async ({ page }) => {
  await page.goto("/login?reason=removed");
  await expect(page.locator(".banner.warn")).toHaveText(/no longer in Frontend Work/);
  await expect(page.locator(".banner.warn")).toHaveAttribute("role", "status");
  await axe(page);
  await page.goto("/login");
  await expect(page.locator(".banner.warn")).toHaveCount(0);
});

test("Login page hydrates without a mismatch warning", async ({ page }) => {
  test.skip(process.env.XENON_E2E_PRODUCTION === "1", "hydration mismatch is only reported in dev");
  const texts: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") texts.push(m.text()); });
  await page.goto("/login", { waitUntil: "networkidle" });
  // Narrow on purpose: the dev-only font error on /login is out of scope here.
  expect(texts.filter((t) => /didn't match|hydration-mismatch/.test(t))).toEqual([]);
});

test("An open tab whose member was removed lands on the removed notice", async ({ page }) => {
  await login(page);
  await page.route("/api/state", (route) => route.fulfill({ status: 401, json: { error: "unauthorized", reason: "removed" } }));
  await page.goto("/");
  await page.waitForURL("/login?reason=removed");
  await expect(page.locator(".banner.warn")).toHaveText(/no longer in Frontend Work/);
});

test("Orbit animation stops under reduced motion and runs otherwise", async ({ browser, baseURL }) => {
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    const context = await browser.newContext({ baseURL, reducedMotion });
    const page = await context.newPage();
    await page.goto("/login");
    for (const sel of [".orbits .ring", ".orbits .upright"]) {
      const name = await page.locator(sel).first().evaluate((el) => getComputedStyle(el).animationName);
      expect(name === "none").toBe(reducedMotion === "reduce");
    }
    await context.close();
  }
});

test("Agents screen", async ({ page }) => {
  await login(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Plane tickets/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Needs you", exact: true })).toHaveCount(0);
  const plane = page.getByRole("tabpanel", { name: /Plane tickets/ });
  await expect(plane.getByRole("heading", { name: "Plane tickets" })).toBeAttached();
  await expect(plane.getByText("FRONTENDWO-17")).toBeVisible();
  await axe(page);
  await page.getByRole("tab", { name: /Needs you/ }).click();
  await expect(page.getByRole("tabpanel", { name: /Needs you/ }).getByRole("heading", { name: "Needs you", exact: true })).toBeAttached();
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

test("Favicon is public, other pages stay gated", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL: baseURL!.replace("localhost", "127.0.0.1") });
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
  const planeTab = page.getByRole("tab", { name: /Plane tickets/ });
  await expect(planeTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("n");
  await expect(planeTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("s");
  await expect(page.getByText(/Synced/)).toBeVisible();
  await page.goto("/queue");
  await expect(page.locator(".qrow").first()).toBeVisible();
  await expect(async () => { await page.keyboard.press("n"); await expect(page).toHaveURL(/\/(tickets|sessions)\/FRONTENDWO-/, { timeout: 1000 }); }).toPass();
  await page.goto("/");
  await expect(planeTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+1");
  await expect(page.getByRole("region", { name: "Helium latest output" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/sessions\/FRONTENDWO-13$/);
  await page.goto("/queue");
  await expect(page.locator(".qrow").first()).toBeVisible();
  await page.keyboard.press("Control+1");
  await expect(page).toHaveURL(/\/sessions\/FRONTENDWO-13$/);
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

test("Home feed sorts all open tickets by creation and keeps unseen separate from New", async ({ page }) => {
  await login(page, "S12");
  await page.goto("/");
  const feed = page.getByRole("region", { name: "Plane tickets" });
  const rows = feed.locator(".home-ticket");
  await expect(rows).toHaveCount(6);
  expect(await rows.evaluateAll((list) => list.map((r) => r.getAttribute("data-ticket-ref")))).toEqual(
    ["FRONTENDWO-15", "FRONTENDWO-16", "FRONTENDWO-17", "FRONTENDWO-12", "FRONTENDWO-13", "FRONTENDWO-14"],
  );
  await expect(feed.getByText("Creation date unavailable")).toBeVisible();
  const footer = rows.filter({ hasText: "Update footer links" });
  await expect(footer.getByLabel("Unseen ticket")).toBeVisible();
  await expect(footer).not.toContainText("<img src=x onerror=alert(1)>");
  await expect(footer.locator(".home-ticket-heading").getByRole("link")).toHaveText("Update footer links");
  await expect(footer.locator(".home-owner, .home-excerpt")).toHaveCount(0);
  await expect(rows.filter({ hasText: "FRONTENDWO-16" }).locator(".home-owner")).toHaveText("Neon");
  await expect(rows.filter({ hasText: "FRONTENDWO-14" }).locator(".home-owner .avatar")).toHaveAttribute("aria-label", "Xenon");
  const getSeen = async () => (await (await page.request.get("/api/state")).json()).tickets.find((t: { ref: string }) => t.ref === "FRONTENDWO-15").seen;
  await page.request.get("/api/tickets/FRONTENDWO-15");
  expect(await getSeen()).toBe(false);
  await footer.getByRole("link", { name: "Update footer links" }).click();
  await expect(page).toHaveURL(/\/tickets\/FRONTENDWO-15$/);
  await expect.poll(getSeen).toBe(true);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Agents" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await feed.getByRole("button", { name: "New 1" }).click();
  await expect(rows).toHaveCount(1);
  await expect(footer.getByLabel("Unseen ticket")).toHaveCount(0);
  await footer.getByRole("button", { name: "Draft prompt" }).click();
  await expect(feed.getByRole("button", { name: "New 0" })).toBeVisible();
  await expect(feed.getByText("No tickets match this filter.")).toBeVisible();
  await expect(page.getByText("Drafting FRONTENDWO-15")).toBeVisible();
  await feed.getByRole("button", { name: "Agents 3" }).click();
  await expect(rows).toHaveCount(3);
  const forYou = feed.getByRole("button", { name: "For you 4" });
  await forYou.focus();
  await page.keyboard.press("Space");
  await expect(forYou).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(4);
});

test("Home requests route to review, comment or terminal; waits and bell update independently via WS", async ({ page }) => {
  await login(page, "S12");
  await page.goto("/");
  const needsTab = page.getByRole("tab", { name: "Needs you 4 waiting" });
  const planeTab = page.getByRole("tab", { name: "Plane tickets 6 open" });
  await needsTab.click();
  const requests = page.getByRole("region", { name: "Needs you" });
  await expect(requests.getByText(/^4 items · sorted by priority · oldest waiting/)).toBeVisible();
  const review = requests.getByRole("link", { name: "Open review" });
  await expect(review).toHaveAttribute("href", "https://lavish.example.test/plan/17");
  await expect(requests.getByRole("link", { name: "Review prompt" })).toHaveAttribute("href", "/tickets/FRONTENDWO-12");
  await expect(requests.getByRole("link", { name: "Review comment" })).toHaveAttribute("href", "/tickets/FRONTENDWO-14");
  await expect(requests.getByRole("link", { name: "Open terminal" })).toHaveAttribute("href", "/sessions/FRONTENDWO-16");
  await expect(page.getByRole("heading", { name: "2 agents need you" })).toBeVisible();
  const bell = page.getByRole("button", { name: "Notifications, 4 unread" });
  await expect(bell).toBeVisible();
  const slot = page.getByRole("button", { name: /^Neon, Waiting on you/ });
  await planeTab.click();
  await slot.click();
  const peek = page.getByRole("region", { name: "Neon latest output" });
  await expect(peek).toContainText("[y/n]");
  await expect(peek.getByRole("button")).toHaveCount(0);
  let inputPosts = 0;
  await page.route("**/input", async (route) => { inputPosts++; await route.continue(); });
  await page.keyboard.press("y");
  await page.keyboard.press("n");
  await expect(review).toBeFocused();
  await expect(needsTab).toHaveAttribute("aria-selected", "true");
  const actions = requests.locator(".home-request-action");
  for (const index of [1, 2, 3, 0]) {
    await page.keyboard.press("n");
    await expect(actions.nth(index)).toBeFocused();
  }
  expect(inputPosts).toBe(0);
  expect((await page.request.post("/api/sessions/s-16/input", { data: { data: "y\n" } })).status()).toBe(404);
  await expect(bell).toBeVisible();
  await page.request.post("/api/notifications/4/read");
  await expect(page.getByRole("button", { name: "Notifications, 3 unread" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "2 agents need you" })).toBeVisible();
  const marked = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/tickets/FRONTENDWO-16/seen"));
  await peek.getByRole("link", { name: "Open terminal" }).click();
  await expect(page).toHaveURL(/\/sessions\/FRONTENDWO-16$/);
  await marked;
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Agents" }).click();
  await expect(page.getByRole("heading", { name: "2 agents need you" })).toBeVisible();
  await page.request.get("/api/fixture/state?id=S6");
  await expect(page.getByRole("heading", { name: "1 agent needs you" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications, 0 unread" })).toBeVisible();
});

test("Home preserves rows while syncing or stale and distinguishes empty, full and recovery states", async ({ page }) => {
  await login(page, "S1");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your crew is ready" })).toBeVisible();
  const disabled = page.getByRole("button", { name: /Krypton,? Disabled slot/ });
  const idle = page.getByRole("button", { name: /Helium,? Free, napping/ });
  await expect(disabled).toBeDisabled();
  await expect(disabled.locator(".st-idle")).toHaveCount(1);
  await expect(disabled.locator(".home-cell-avatar")).toHaveCSS("filter", "grayscale(1)");
  await expect(idle).toBeEnabled();
  await expect(idle.locator(".home-cell-avatar")).toHaveCSS("filter", "none");
  const needs = page.getByRole("tab", { name: /Needs you/ });
  const plane = page.getByRole("tab", { name: /Plane tickets/ });
  await expect(needs).toHaveAccessibleName("Needs you 0 waiting");
  await expect(needs.locator(".home-tab-count")).not.toHaveClass(/waiting/);
  await page.keyboard.press("n");
  await expect(plane).toHaveAttribute("aria-selected", "true");
  await needs.click();
  await expect(page.getByText("Nothing needs you right now.")).toBeVisible();
  await plane.click();
  await expect(page.getByText("Sync Frontend Work to pull open tickets.")).toBeVisible();
  const scenario = (id: string) => page.request.get(`/api/fixture/state?id=${id}`);
  await scenario("S2");
  await expect(page.getByText("Frontend Work is all clear.")).toBeVisible();
  await scenario("S3");
  await expect(page.getByText("Pulling from Plane…")).toBeVisible();
  await expect(page.locator(".home-ticket")).toHaveCount(5);
  await scenario("S4");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach Plane" })).toBeVisible();
  await expect(page.getByText(/Sync failed · .*stale/)).toBeVisible();
  await expect(page.locator(".home-ticket")).toHaveCount(5);
  await scenario("S13");
  await expect(page.getByRole("alert").filter({ hasText: "Plane rejected the token" })).toBeVisible();
  await expect(page.locator(".home-ticket")).toHaveCount(5);
  await scenario("S10");
  await expect(page.locator(".capacity")).toContainText("3 / 3 running · 1 queued");
  await needs.click();
  await expect(page.getByRole("link", { name: "View queued prompt" })).toHaveAttribute("href", "/tickets/FRONTENDWO-12");
  await scenario("S7");
  await page.getByRole("button", { name: /Helium, Failed · exit 1/ }).click();
  await expect(page.getByRole("link", { name: "Open recovery" })).toHaveAttribute("href", "/sessions/FRONTENDWO-13");
  await scenario("S11");
  await expect(page.getByRole("button", { name: /Helium, Interrupted/ })).toHaveAttribute("aria-pressed", "true");
});

async function longHomeFixture(page: Page) {
  await login(page, "S12");
  const title = `Unbroken${"title".repeat(40)}`;
  await page.route("/api/state", async (route) => {
    const response = await route.fetch(), state = await response.json();
    const ticket = state.tickets.find((t: { ref: string }) => t.ref === "FRONTENDWO-15");
    const extra = Array.from({ length: 100 }, (_, i) => ({ ...ticket, ref: `FRONTENDWO-${100 + i}`, title }));
    await route.fulfill({ response, json: { ...state, tickets: [...state.tickets, ...extra] } });
  });
  return title;
}

test("Home desktop fixes stage and tabs while the active panel scrolls, then resets scroll on tab activation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longHomeFixture(page);
  await page.goto("/");
  const stage = page.locator(".home-stage"), bar = page.getByRole("tablist"), header = page.locator(".pagehead");
  const plane = page.getByRole("tab", { name: "Plane tickets 106 open" });
  const needs = page.getByRole("tab", { name: "Needs you 4 waiting" });
  const panel = page.getByRole("tabpanel", { name: /Plane tickets/ });
  await expect(panel).toHaveCSS("overflow-y", "auto");
  await expect(needs.locator(".home-tab-count")).toHaveCSS("background-color", "rgb(245, 165, 36)");
  const before = await Promise.all([stage.boundingBox(), bar.boundingBox(), header.boundingBox()]);
  expect(before.map((r) => r?.width)).toEqual([896, 384, 1376]);
  expect(before[1]!.x - before[0]!.x - before[0]!.width).toBe(32);
  const scroll = () => panel.evaluate((el) => el.scrollTop);
  await panel.hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(scroll).toBeGreaterThan(0);
  expect(await page.evaluate(() => [scrollY, document.documentElement.scrollHeight])).toEqual([0, 900]);
  expect(await Promise.all([stage.boundingBox(), bar.boundingBox(), header.boundingBox()])).toEqual(before);

  await plane.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(needs).toBeFocused();
  await expect(plane).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(plane).toBeFocused();
  await page.keyboard.press("End");
  await expect(needs).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(needs).toHaveAttribute("aria-selected", "true");
  await expect(needs.locator(".home-tab-count")).toHaveCSS("background-color", "rgb(245, 165, 36)");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tabpanel", { name: /Needs you/ })).toBeFocused();
  await page.reload();
  await expect(needs).toHaveAttribute("aria-selected", "true");
  await needs.focus();
  await page.keyboard.press("ArrowRight");
  await expect(plane).toBeFocused();
  await page.keyboard.press("Space");
  await expect(panel).toBeVisible();
  await panel.evaluate((el) => { el.scrollTop = 700; });
  await expect.poll(scroll).toBeGreaterThan(0);
  await needs.click();
  await plane.click();
  await expect.poll(scroll).toBe(0);
  const fresh = await page.context().newPage();
  await fresh.goto("/");
  await expect(fresh.getByRole("tab", { name: /Plane tickets/ })).toHaveAttribute("aria-selected", "true");
  await fresh.close();
});

test("Home keeps filter and pending draft state through tab switches", async ({ page }) => {
  await login(page, "S12");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let posts = 0;
  await page.route("/api/tickets/FRONTENDWO-15/draft", async (route) => { posts++; await pending; await route.continue(); });
  await page.goto("/");
  const newFilter = page.getByRole("button", { name: "New 1" });
  await newFilter.click();
  await page.getByRole("button", { name: "Draft prompt" }).click();
  try {
    await page.getByRole("tab", { name: /Needs you/ }).click();
    await expect(page.getByRole("button", { name: "Starting…" })).toHaveCount(0);
    await page.getByRole("tab", { name: /Plane tickets/ }).click();
    await expect(newFilter).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Starting…" })).toBeDisabled();
    await expect.poll(() => posts).toBe(1);
  } finally { release(); }
  await expect(page.getByRole("button", { name: "New 0" })).toHaveAttribute("aria-pressed", "true");
});

test("Home flower and footer fit changing canvas, with page scroll fallback for short windows and tall banners", async ({ page }) => {
  await login(page, "S12");
  await page.goto("/");
  const slot = page.getByRole("button", { name: /^Neon, Waiting on you/ });
  const output = page.getByRole("region", { name: "Neon latest output" });
  const cells = page.locator(".home-hex");
  const boxes = () => cells.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  for (const [width, height] of [[1440, 800], [1440, 840], [1440, 900], [1440, 1200], [1280, 1200], [1140, 900], [1024, 900], [820, 900], [1440, 720]]) {
    await page.setViewportSize({ width, height });
    const locked = width >= 1140 && height >= 800;
    await expect(page.getByRole("tabpanel", { name: /Plane tickets/ })).toHaveCSS("overflow-y", locked ? "auto" : "visible");
    if (locked) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
      const footer = page.locator(".home-stage-footer");
      await expect(footer).toHaveCSS("height", "64px");
      expect(await footer.evaluate((el) => [...el.querySelectorAll(".home-key, .home-meter > *")].every((part) => {
        const r = part.getBoundingClientRect(), bounds = el.getBoundingClientRect();
        return r.bottom <= bounds.bottom && r.left >= bounds.left && r.right <= bounds.right;
      }))).toBe(true);
    }
    const canvas = (await page.locator(".home-grid").boundingBox())!;
    const before = await boxes();
    expect(before).toHaveLength(7);
    for (const { left, right, top, bottom } of before) {
      expect(left).toBeGreaterThan(canvas.x + 6);
      expect(right).toBeLessThan(canvas.x + canvas.width - 6);
      expect(top).toBeGreaterThan(canvas.y + 6);
      expect(bottom).toBeLessThan(canvas.y + canvas.height - 6);
    }
    const overflow = await cells.evaluateAll((els) => els.flatMap((el) => {
      const cell = el.getBoundingClientRect();
      return [...el.querySelectorAll(".home-cell-meta, .home-cell-avatar, .home-cell-name, .home-cell-status, .home-cell-ticket, .track")].filter((part) => {
        const r = part.getBoundingClientRect();
        // Pointy hex narrows linearly between each tip and the first/last quarter.
        const taper = Math.max(0, cell.height / 4 - Math.min(r.top - cell.top, cell.bottom - r.bottom));
        const inset = taper * 2 * cell.width / cell.height;
        return r.top < cell.top || r.bottom > cell.bottom || r.left < cell.left + inset || r.right > cell.right - inset;
      }).map((part) => `${el.className} ${part.className}`);
    }));
    expect(overflow).toEqual([]);
    const sleepOverlap = await page.locator(".home-cell .zz").evaluateAll((glyphs) => glyphs.flatMap((glyph) => {
      const animation = glyph.getAnimations()[0];
      if (!animation) throw new Error("Expected idle animation with motion enabled");
      const labels = glyph.closest(".home-cell")!.querySelectorAll(".home-cell-meta > span");
      animation.pause();
      const collisions = [500, 1000, 1500, 2000].flatMap((time) => {
        animation.currentTime = time;
        const r = glyph.getBoundingClientRect();
        return [...labels].filter((label) => {
          const rect = label.getBoundingClientRect();
          return r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top;
        }).map((label) => `${label.textContent} @ ${time}ms`);
      });
      animation.play();
      return collisions;
    }));
    expect(sleepOverlap).toEqual([]);
    const glowCentered = await slot.locator(".home-cell-avatar").evaluate((el) => {
      const glow = getComputedStyle(el, "::before"), box = el.getBoundingClientRect(), avatar = el.firstElementChild!.getBoundingClientRect();
      return Math.abs(parseFloat(glow.top) - box.height / 2) < 1 && Math.abs(parseFloat(glow.left) - box.width / 2) < 1
        && Math.abs(avatar.width - box.width) < 1 && Math.abs(avatar.height - box.height) < 1;
    });
    expect(glowCentered).toBe(true);
    await slot.click();
    await expect(output).toContainText("long-unbroken-output-");
    if (locked) {
      expect(await boxes()).toEqual(before);
      await expect(output.locator("p")).toHaveCSS("-webkit-line-clamp", "2");
    }
    await slot.click();
    await expect(output).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.request.get("/api/fixture/state?id=S13");
  const banner = page.getByRole("alert").filter({ hasText: "Plane rejected the token" });
  await expect(banner).toBeVisible();
  await banner.evaluate((el) => { el.style.minHeight = "200px"; });
  await expect(page.getByRole("tabpanel", { name: /Plane tickets/ })).toHaveCSS("overflow-y", "visible");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(800);
  await banner.evaluate((el) => { el.style.removeProperty("min-height"); });
  await expect(page.getByRole("tabpanel", { name: /Plane tickets/ })).toHaveCSS("overflow-y", "auto");
});

test("Home comb avatars sit centred in their hexes on wide screens", async ({ page }) => {
  await login(page, "S10");
  for (const [width, height] of [[1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const avatars = page.locator(".home-hex .home-cell-avatar > .avatar");
    await expect(avatars.first()).toBeVisible();
    const offsets = await avatars.evaluateAll((els) => els.map((el) => {
      const box = el.closest(".home-hex")!.getBoundingClientRect(), avatar = el.getBoundingClientRect();
      return Math.abs(avatar.x + avatar.width / 2 - (box.x + box.width / 2));
    }));
    expect(offsets.length).toBeGreaterThan(0);
    for (const offset of offsets) expect(offset).toBeLessThanOrEqual(0.5);
  }
});

test("Home phone roster, filters and titles fit with 44px targets, light/system and reduced motion", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, reducedMotion: "reduce", colorScheme: "light" });
  const page = await context.newPage();
  const title = await longHomeFixture(page);
  await page.goto("/");
  const slot = page.getByRole("button", { name: /^Neon, Waiting on you/ });
  const output = page.getByRole("region", { name: "Neon latest output" });
  const detectors = ".home-filter, .home-cell:is(button), .home-tablist button, .home-ticket-footer a, .home-queue-link, .railitem, .pagehead .btn, .pagehead .iconbtn";
  for (const width of [768, 390, 372, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(".home-og")).toBeHidden();
    const filters = await page.locator(".home-filter").evaluateAll((els) => els.map((el) => ({
      y: el.getBoundingClientRect().y, fits: el.scrollWidth <= el.clientWidth,
    })));
    expect(filters).toHaveLength(4);
    expect(filters.every(({ y, fits }) => y === filters[0].y && fits)).toBe(true);
    const titleLink = page.getByRole("link", { name: title, exact: true }).first();
    expect(await titleLink.evaluate((el) => el.scrollWidth <= el.clientWidth && (innerWidth > 390 || el.getBoundingClientRect().height > 60))).toBe(true);
    expect(await page.locator(detectors).evaluateAll((els) => els.every((el) => el.getBoundingClientRect().height >= 44))).toBe(true);
    await slot.tap();
    await expect(output).toContainText("long-unbroken-output-");
    await expect(output.getByRole("link", { name: "Open terminal" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await slot.tap();
    await expect(output).toHaveCount(0);
  }
  await expect(page.locator(".home-cell .st-waiting").first()).toHaveCSS("animation-name", "none");
  await page.getByRole("button", { name: "Theme: dark. Switch to light" }).tap();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("tab", { name: /Needs you/ }).tap();
  const requestActions = page.getByRole("tabpanel").locator(".home-request-action");
  expect(await requestActions.evaluateAll((els) => els.every((el) => el.getBoundingClientRect().height >= 44))).toBe(true);
  await page.getByRole("button", { name: "Notifications, 4 unread" }).tap();
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await axe(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Theme: light. Switch to system" }).tap();
  await expect(page.getByRole("button", { name: "Theme: system. Switch to dark" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await context.close();
});

test("Floating chat: launcher everywhere, thread survives navigation, full screen, sheet, drag", async ({ page, browser, baseURL }) => {
  await login(page, "S10");
  const launcher = page.getByRole("button", { name: "Ask Xenon about the code" });
  for (const p of ["/", "/queue", "/sessions"]) { await page.goto(p); await expect(launcher).toBeVisible(); }
  const viewer = await browser.newContext({ baseURL });
  const vp = await viewer.newPage();
  await loginAs(vp, "fixture-viewer", "S10");
  await vp.goto("/queue");
  await expect(vp.getByRole("button", { name: "Ask Xenon about the code" })).toBeVisible();
  await viewer.close();
  await page.context().clearCookies();
  await page.goto("/login");
  await expect(page.getByRole("button", { name: /Ask Xenon/ })).toHaveCount(0);
  await login(page, "S10");

  await page.goto("/queue");
  await launcher.click();
  const panel = page.getByRole("region", { name: "Ask about the code" });
  await expect(panel).toBeVisible();
  await axe(page);
  await panel.getByLabel("Question").fill("Where is login handled?");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel).toContainText("src/pages/Login/LoginForm.tsx:58");
  await expect(panel.locator(".ask-cite").first()).toBeVisible();
  // a long file:line chip must wrap, never make the thread scroll sideways
  await expect(panel).toContainText("useAuthSessionRefreshWithRetryAndBackoff.ts:41");
  expect(await panel.locator(".ask-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // steps pill: collapsed summary opens to a list that never scrolls sideways
  const pill = panel.getByRole("button", { name: /Looked at 1 file · searched 1 time/ });
  await expect(pill).toHaveAttribute("aria-expanded", "false");
  await pill.click();
  await expect(panel.locator(".ask-steplist li")).toHaveCount(2);
  expect(await panel.locator(".ask-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await pill.click();
  await expect(panel.locator(".ask-steplist")).toHaveCount(0);
  // every select gets the custom chevron; .search keeps the native box
  const sel = await panel.getByLabel("Project").evaluate((el) => { const c = getComputedStyle(el); return [c.appearance, c.paddingRight, c.backgroundImage.startsWith("url(")]; });
  expect(sel).toEqual(["none", "28px", true]);
  await page.getByRole("link", { name: "Sessions" }).click();
  await expect(page).toHaveURL(/\/sessions/);
  await expect(panel).toContainText("src/pages/Login/LoginForm.tsx:58");
  await panel.getByLabel("Question").fill("And then?");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel).toContainText("Following up");
  await axe(page);

  await panel.getByRole("button", { name: "Full screen" }).click();
  const box = await panel.boundingBox();
  expect(box?.x).toBe(64);
  await page.keyboard.press("Escape");
  expect((await panel.boundingBox())?.width).toBe(400);
  await panel.getByRole("button", { name: "New thread" }).click();
  await expect(panel).toContainText("Ask how");
  await expect(panel).not.toContainText("Following up");
  await panel.getByRole("button", { name: "Minimize" }).click();
  await expect(panel).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 800 });
  await launcher.click();
  const sheet = await panel.boundingBox();
  expect([sheet?.x, sheet?.width, sheet?.y! + sheet?.height!]).toEqual([0, 390, 800]);
  await axe(page);
  await panel.getByRole("button", { name: "Minimize" }).click();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => localStorage.removeItem("xenon.ask.greeted"));
  await page.reload();
  const at = (await launcher.boundingBox())!;
  await page.mouse.move(at.x + 38, at.y + 38);
  await page.mouse.down();
  await page.mouse.move(at.x - 800, at.y - 100, { steps: 8 });
  await page.mouse.up();
  await expect(panel).toHaveCount(0); // a drag does not open the chat
  await expect.poll(async () => (await launcher.boundingBox())?.x).toBe(88);
  await page.reload();
  expect((await launcher.boundingBox())?.x).toBe(88);
  const greet = (await page.locator(".ask-greet").boundingBox())!;
  expect(greet.x + greet.width).toBeLessThanOrEqual(1280);
  expect(greet.x).toBeGreaterThanOrEqual(0);
  await launcher.click();
  expect((await panel.boundingBox())?.x).toBe(88);
  await panel.getByRole("button", { name: "Minimize" }).click();
  const still = (await launcher.boundingBox())!;
  await launcher.click();
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())?.x).toBe(88);
  expect(still.x).toBe(88);
  await axe(page);
});

test("Floating chat: thinking card, trailing dots and jump pill while streaming", async ({ page }) => {
  await login(page, "S10");
  await page.setViewportSize({ width: 1280, height: 800 });
  // the fixture answers instantly, so stub /api/ask with a stream the test controls
  await page.addInitScript(() => {
    const real = window.fetch.bind(window), enc = new TextEncoder();
    let ctl: ReadableStreamDefaultController<Uint8Array>;
    (window as unknown as Record<string, unknown>).askPush = (ev: object) => ctl.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
    (window as unknown as Record<string, unknown>).askEnd = () => ctl.close();
    window.fetch = (input, init) => {
      if (String(input).includes("/api/ask") && init?.method === "POST") return Promise.resolve(new Response(new ReadableStream({ start: (c) => { ctl = c; } })));
      return real(input, init);
    };
  });
  await page.goto("/queue");
  await page.getByRole("button", { name: "Ask Xenon about the code" }).click();
  const panel = page.getByRole("region", { name: "Ask about the code" });
  await panel.getByLabel("Question").fill("Walk me through it");
  await panel.getByRole("button", { name: "Send" }).click();
  const think = panel.locator(".ask-think");
  await expect(think).toContainText("Thinking…");
  const push = (ev: object) => page.evaluate((e) => (window as unknown as { askPush(e: object): void }).askPush(e), ev);
  await push({ type: "tool", name: "Read", path: "src/a.ts" });
  await expect(think).toContainText("Reading a.ts");
  await push({ type: "text", text: "First line. ".repeat(10) });
  await expect(think).toHaveCount(0);
  await expect(panel.locator(".ask-dots.trail")).toHaveCount(1);
  await expect(panel.locator(".ask-steps")).toHaveCount(0); // pill waits for the answer to finish
  // scroll up: the view stays and the pill appears
  const body = panel.locator(".ask-body");
  await push({ type: "text", text: "\nmore text line".repeat(80) });
  await expect.poll(() => body.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
  await body.evaluate((el) => new Promise<void>((done) => { el.scrollTop = 0; el.addEventListener("scroll", () => requestAnimationFrame(() => done()), { once: true }); }));
  await expect(panel.locator(".ask-jump")).toHaveCount(0);
  await push({ type: "text", text: "\neven more".repeat(40) });
  await expect(panel.locator(".ask-jump")).toBeVisible();
  expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
  await panel.locator(".ask-jump").click();
  await expect(panel.locator(".ask-jump")).toHaveCount(0);
  await expect.poll(() => body.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(48);
  await push({ type: "done" });
  await page.evaluate(() => (window as unknown as { askEnd(): void }).askEnd());
  await expect(panel.locator(".ask-dots")).toHaveCount(0);
  await expect(panel.locator(".ask-steps")).toContainText("Looked at 1 file");
  const sc = await body.evaluate((el) => { const c = getComputedStyle(el); return [c.overscrollBehaviorY, c.scrollbarWidth]; });
  expect(sc).toEqual(["contain", "thin"]);
});

test("Floating chat: history reopens a thread and a follow-up continues it", async ({ page }) => {
  await login(page, "S10");
  await page.goto("/queue");
  await page.getByRole("button", { name: "Ask Xenon about the code" }).click();
  const panel = page.getByRole("region", { name: "Ask about the code" });
  await panel.getByLabel("Question").fill("Where is login handled?");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel).toContainText("src/pages/Login/LoginForm.tsx:58");
  await panel.getByRole("button", { name: "New thread" }).click();
  await expect(panel).not.toContainText("LoginForm.tsx:58");
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.getByLabel("Question")).toHaveCount(0);
  await axe(page);
  const row = panel.locator(".ask-hrow", { hasText: "Where is login handled?" }).first();
  await expect(row).toContainText("just now");
  await expect(panel.locator(".ask-hlabel").first()).toHaveText("Today");
  await row.click();
  await expect(panel).toContainText("src/pages/Login/LoginForm.tsx:58");
  await expect(panel.locator(".ask-steps")).toContainText("Looked at 1 file");
  await panel.getByLabel("Question").fill("And then?");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel).toContainText("Following up");
  await expect(panel).toContainText("src/pages/Login/LoginForm.tsx:58");
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.locator(".ask-hrow.current")).toHaveAttribute("aria-current", "true");
  await axe(page);
  await panel.getByRole("button", { name: "Back to chat" }).click();
  await expect(panel.getByLabel("Question")).toBeVisible();
});

test("Floating chat: history empty state, groups, gone thread, disabled while answering", async ({ page }) => {
  await login(page, "S10");
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  let list: object[] = [];
  await page.route("**/api/ask/threads", (r) => r.fulfill({ json: { threads: list } }));
  await page.route("**/api/ask/threads/dead", (r) => r.fulfill({ json: { id: "dead", project: "S10", title: "Old question", turns: [{ q: "Old question", a: "Old answer", blocked: 0, steps: [] }], gone: true, updatedAt: ago(864e5 * 20), session: "x" } }));
  await page.goto("/queue");
  await page.getByRole("button", { name: "Ask Xenon about the code" }).click();
  const panel = page.getByRole("region", { name: "Ask about the code" });
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel).toContainText("No past threads yet");
  await axe(page);
  await panel.getByRole("button", { name: "Ask a question" }).click();
  await expect(panel.getByLabel("Question")).toBeFocused();

  list = [
    { id: "a", project: "S10", title: "Fresh question", updatedAt: ago(5 * 6e4) },
    { id: "b", project: "S10", title: "Older question ".repeat(12), updatedAt: ago(864e5 * 40) },
    { id: "dead", project: "S10", title: "Old question", updatedAt: ago(864e5 * 20) },
  ];
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.locator(".ask-hlabel")).toHaveText(["Today", "Older"]);
  await expect(panel.locator(".ask-hrow").first()).toContainText("5 min ago");
  expect(await panel.locator(".ask-hist").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await axe(page);
  await panel.locator(".ask-hrow", { hasText: "Old question" }).click();
  await expect(panel.locator(".ask-note")).toContainText("can't be continued");
  await expect(panel.getByLabel("Question")).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Send" })).toBeDisabled();
  await panel.getByRole("button", { name: "New thread" }).first().click();
  await expect(panel.getByLabel("Question")).toBeEnabled();

  // History is off while an answer runs (the request never completes)
  await page.route("**/api/ask", () => {});
  await panel.getByLabel("Question").fill("Hold on");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel.getByRole("button", { name: "History" })).toBeDisabled();
  await panel.getByRole("button", { name: "Stop" }).click();
  await expect(panel.getByRole("button", { name: "History" })).toBeEnabled();
});

test("Session workflow tab: lanes, card, rows, divider, terminal stays connected, axe", async ({ page }) => {
  await login(page);
  let sockets = 0;
  page.on("websocket", (w) => { if (w.url().includes("/ws/terminal/s-13")) sockets++; });
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.locator(".xterm").first()).toBeVisible();
  await expect.poll(() => sockets).toBe(1);
  await page.getByRole("button", { name: "Workflow", exact: true }).click();
  await expect(page.getByRole("button", { name: "Workflow", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const lane of ["You", "Session", "Runner", "Helpers"]) await expect(page.locator(".wf-lane").filter({ hasText: lane })).toBeVisible();
  await expect(page.locator(".wf-head")).toContainText("Tier L");
  // card: opens on click, Esc closes
  await page.getByRole("button", { name: "Session: /forge, Done" }).click();
  await expect(page.getByRole("dialog", { name: "/forge" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // handoff row: Enter opens, then closes
  const row = page.locator(".wf-item button.wf-row").first();
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".wf-item button.wf-row").nth(1)).toBeFocused();
  // divider: keyboard resizes, double-click resets
  const top = page.locator(".wf-top"), h0 = (await top.boundingBox())!.height;
  await page.locator(".wf-grip").focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await top.boundingBox())!.height).not.toBe(h0);
  await page.locator(".wf-grip").dblclick();
  await expect.poll(async () => (await top.boundingBox())!.height).toBe(h0);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished))); // axe samples colours, so wait out the entrance fades
  await axe(page);
  // the view survives a reload, and the terminal never reconnected while hidden
  await page.reload();
  await expect(page.getByRole("button", { name: "Workflow", exact: true })).toHaveAttribute("aria-pressed", "true");
  sockets = 0;
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.locator(".pane:not([hidden]) .xterm")).toBeVisible();
  await page.getByRole("button", { name: "Workflow", exact: true }).click();
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  expect(sockets).toBe(1); // one socket after the reload, none from switching
});

test("Session workflow tab: waiting gate on s-17", async ({ page }) => {
  await login(page);
  await page.goto("/sessions/FRONTENDWO-17");
  await page.getByRole("button", { name: "Workflow", exact: true }).click();
  await expect(page.getByRole("button", { name: "You: Answer 2 questions, Waiting for you" })).toBeVisible();
});

test("Session graph tab: three-way switch, live replay, keyboard card, axe", async ({ page }) => {
  await login(page);
  let sockets = 0;
  page.on("websocket", (w) => { if (w.url().includes("/ws/terminal/s-13")) sockets++; });
  await page.goto("/sessions/FRONTENDWO-13");
  await expect(page.locator(".xterm").first()).toBeVisible();
  await expect.poll(() => sockets).toBe(1);
  for (const n of ["Terminal", "Workflow", "Graph"]) await expect(page.getByRole("button", { name: n, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await expect(page.getByRole("button", { name: "Graph", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ag-node", { hasText: "Ship plan" })).toBeVisible();
  // live replay: the reviewer appears, Bash counts up, the failed Read shows in the bar
  await expect(page.locator(".ag-node", { hasText: "Review · tests" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bash, tool, 13 calls/ })).toBeVisible();
  await expect(page.locator(".ag-chip", { hasText: "1 failed" })).toBeVisible();
  // keyboard: Enter opens the card, Esc closes it and returns focus
  const node = page.getByRole("button", { name: /^Ship plan/ });
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".ag-card")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ag-card")).toHaveCount(0);
  await expect(node).toBeFocused();
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)));
  await axe(page);
  // the choice survives a reload; the terminal never reconnected while hidden
  await page.reload();
  await expect(page.getByRole("button", { name: "Graph", exact: true })).toHaveAttribute("aria-pressed", "true");
  sockets = 0;
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.locator(".pane:not([hidden]) .xterm")).toBeVisible();
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  expect(sockets).toBe(1);
});

test("Session graph tab: reduced motion runs no animations and nodes still appear", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  await page.goto("/sessions/FRONTENDWO-13");
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  await expect(page.locator(".ag-node", { hasText: "Ship plan" })).toBeVisible();
  const running = await page.evaluate(() => document.querySelector(".ag")!.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);
  expect(running).toBe(0);
  await context.close();
});
