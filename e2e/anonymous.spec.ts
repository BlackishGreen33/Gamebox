import { expect, test } from "@playwright/test";

const gameId = "12345678-1234-4321-8234-123456789abc";

test("opening the workspace sends signed-out visitors to Gamebox sign-in", async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/sign-in(?:[/?]|$)/);
  await expect(page).toHaveTitle(/Gamebox/);
});

test("language selection updates the page and survives reloads and auth navigation", async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
  await page.goto("/sign-in");

  const language = page.locator("html");
  await expect(language).toHaveAttribute("lang", "en-US");
  await page.getByRole("combobox", { name: "Language" }).focus();
  const sameOrigin = "http://localhost:3100/**";
  const requests: string[] = [];
  await page.route(sameOrigin, (route) => {
    requests.push(route.request().method());
    return route.abort();
  });
  await page.getByRole("combobox", { name: "Language" }).selectOption("zh-CN");
  await expect(language).toHaveAttribute("lang", "zh-CN");
  await expect(page).toHaveTitle("Gamebox | 用 AI 制作 3D 游戏");
  await expect(page.getByRole("combobox", { name: "语言" })).toBeFocused();
  expect(requests).toEqual([]);

  await page.unroute(sameOrigin);
  await page.reload();
  const simplifiedSelector = page.getByRole("combobox", { name: "语言" });
  await expect(simplifiedSelector).toHaveValue("zh-CN");
  await simplifiedSelector.selectOption("zh-TW");
  await expect(language).toHaveAttribute("lang", "zh-TW");

  await page.goto("/sign-up");
  const traditionalSelector = page.getByRole("combobox", { name: "語言" });
  await expect(traditionalSelector).toHaveValue("zh-TW");
  await expect(page).toHaveTitle("Gamebox | 用 AI 製作 3D 遊戲");
  await traditionalSelector.selectOption("en-US");
  await expect(language).toHaveAttribute("lang", "en-US");
});

for (const route of ["preview", "chat"]) {
  test(`the ${route} route returns a private 404 without an active organization`, async ({ request }) => {
    const response = await request.get(`/api/games/${gameId}/${route}`, { maxRedirects: 0 });

    expect(response.status()).toBe(404);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Game not found" });
  });
}
