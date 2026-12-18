import { expect, test } from "@playwright/test";

const gameId = "12345678-1234-4321-8234-123456789abc";

test("Next serves native Go health alongside existing app routes", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["cache-control"]).toBe("no-store");
  expect(await health.json()).toEqual({ service: "gamebox", backend: "go" });

  const unknown = await request.get("/api/not-a-gamebox-route");
  expect(unknown.status()).toBe(404);

  const monitoring = await request.get("/monitoring", { maxRedirects: 0 });
  expect(monitoring.status()).toBe(404);
  expect(monitoring.headers()["content-type"]).toContain("text/html");
});

test("opening the workspace sends signed-out visitors to Gamebox sign-in", async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in(?:[/?]|$)/);
  await expect(page).toHaveTitle(/Gamebox/);
});

test("language selection updates the page and survives reloads and auth navigation", async ({ page, baseURL }) => {
  await page.route("https://**/*", (route) => route.abort());
  await page.goto("/sign-in");

  const language = page.locator("html");
  await expect(language).toHaveAttribute("lang", "en-US");
  await page.getByRole("combobox", { name: "Language" }).focus();
  const sameOrigin = `${baseURL}/**`;
  const requests: string[] = [];
  await page.route(sameOrigin, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    // Clerk loads the selected translation from a static script on demand.
    if (request.resourceType() === "script" && pathname.startsWith("/_next/static/")) return route.continue();
    requests.push(`${request.method()} ${pathname}`);
    return route.abort();
  });
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: "English", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("combobox", { name: "Language" })).toBeFocused();
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文" }).click();
  await expect(language).toHaveAttribute("lang", "zh-CN");
  await expect(page).toHaveTitle("Gamebox | 用 AI 制作 3D 游戏");
  await expect(page.getByRole("combobox", { name: "语言" })).toBeFocused();
  expect(requests).toEqual([]);

  await page.unroute(sameOrigin);
  await page.reload();
  const simplifiedSelector = page.getByRole("combobox", { name: "语言" });
  await expect(simplifiedSelector.getByText("简体中文", { exact: true })).toBeVisible();
  await simplifiedSelector.click();
  await page.getByRole("option", { name: "繁體中文" }).click();
  await expect(language).toHaveAttribute("lang", "zh-TW");

  await page.goto("/sign-up");
  const traditionalSelector = page.getByRole("combobox", { name: "語言" });
  await expect(traditionalSelector.getByText("繁體中文", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Gamebox | 用 AI 製作 3D 遊戲");
  await traditionalSelector.click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(language).toHaveAttribute("lang", "en-US");
});

test("the language menu respects reduced motion and restores keyboard focus", async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/sign-in");

  const trigger = page.getByRole("combobox", { name: "Language" });
  const menu = page.getByRole("listbox");
  const popup = page.locator("[data-slot=select-content]");
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(menu).toBeVisible();
  await expect(popup).toHaveCSS("transition-property", "scale, opacity");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.keyboard.press("ArrowDown");
  await expect(menu).toBeVisible();
  await expect(popup).toHaveCSS("transition-duration", "0s");
  await expect(menu.getByRole("option", { name: "English", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const route of ["preview", "chat"]) {
  test(`the ${route} route returns a private 404 without an active organization`, async ({ request }) => {
    const response = await request.get(`/api/games/${gameId}/${route}`, { maxRedirects: 0 });

    expect(response.status()).toBe(404);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Game not found" });
  });
}

test("sidebar writes validate their input and require an active organization", async ({ request }) => {
  const malformed = await request.patch("/api/sidebar", {
    headers: { "content-type": "application/json" },
    data: "{",
  });
  expect(malformed.status()).toBe(400);

  const response = await request.patch("/api/sidebar", {
    data: { kind: "pin", id: gameId, value: true },
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
});

test("version writes still reach the private Go route", async ({ request }) => {
  const response = await request.post(`/api/games/${gameId}/versions`, {
    data: { action: "revoke", shareId: gameId },
  });
  expect(response.status()).toBe(404);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: "Game not found" });
});

test("the workbench follows the system theme until the keyboard shortcut pins a choice", async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");

  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(32, 28, 25)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 242, 237)");
  await page.keyboard.press("d");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.keyboard.press("d");
  await expect(page.locator("html")).toHaveClass(/\blight\b/);
});
