import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import PublishedGame from "@/app/play/[gameId]/[shareId]/page";

const services = vi.hoisted(() => ({
  findGame: vi.fn(),
  getRunningSandbox: vi.fn(),
  executeCommand: vi.fn(),
  sign: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("@/libs/i18n/server", () => ({ getLocale: () => "en-US" }));
vi.mock("@/libs/db", async () => ({
  ...(await import("@/libs/db/schema")),
  db: { select: () => ({ from: () => ({ where: () => ({ limit: services.findGame }) }) }) },
}));
vi.mock("@/libs/daytona/utils", () => ({ GAME_DIR: "/game", getRunningSandbox: services.getRunningSandbox }));
vi.mock("@/libs/observability", () => ({ logger: { warn: services.warn } }));

const gameId = "01234567-1234-4321-8234-123456789abc";
const shareId = "76543210-1234-4321-8234-123456789abc";
const sensitive = "https://internal.gamebox.test/?token=demo";

beforeEach(() => {
  vi.resetAllMocks();
  services.findGame.mockResolvedValue([{ sandboxId: "fixture-sandbox" }]);
  services.getRunningSandbox.mockResolvedValue({
    sandbox: { process: { executeCommand: services.executeCommand }, getSignedPreviewUrl: services.sign },
  });
  services.executeCommand.mockImplementation(async (command: string) =>
    command.startsWith("python3") ? { exitCode: 0, result: '{"status":"ok"}' } : { exitCode: 0, result: "" },
  );
  services.sign.mockResolvedValue({ url: "https://signed.gamebox.test/" });
});

async function visit(id = gameId) {
  const markup = await PublishedGame({
    params: Promise.resolve({ gameId: id, shareId }),
    searchParams: Promise.resolve({}),
  });
  return renderToStaticMarkup(createElement("div", null, markup));
}

it.each(["invalid", "missing", "revoked", "unavailable", "verification error", "lookup error"])(
  "gives no indication that a share or game exists when %s",
  async (failure) => {
    if (failure === "missing") services.findGame.mockResolvedValue([]);
    if (failure === "lookup error") services.findGame.mockRejectedValue(new Error(sensitive));
    if (failure === "revoked") {
      services.executeCommand.mockResolvedValueOnce({ exitCode: 0, result: '{"status":"unavailable"}' });
    }
    if (failure === "unavailable") services.getRunningSandbox.mockRejectedValue(new Error(sensitive));
    if (failure === "verification error") services.executeCommand.mockRejectedValueOnce(new Error(sensitive));
    await expect(visit(failure === "invalid" ? "invalid" : gameId)).rejects.toThrow("not found");
    expect(services.sign).not.toHaveBeenCalled();
    expect(JSON.stringify(services.warn.mock.calls)).not.toContain(sensitive);
  },
);

it.each(["server", "signature"])("offers a retry after verification if %s fails", async (failure) => {
  if (failure === "server") {
    services.executeCommand.mockResolvedValueOnce({ exitCode: 0, result: '{"status":"ok"}' });
    services.executeCommand.mockRejectedValueOnce(new Error(sensitive));
  } else {
    services.sign.mockRejectedValueOnce(new Error(sensitive)).mockRejectedValueOnce(new Error(sensitive));
  }
  const retry = await visit();
  expect(retry).toContain(`<form action="/play/${gameId}/${shareId}" method="get">`);
  expect(retry).toContain(">Try again</button>");
  expect(retry).not.toContain("<iframe");
  expect(retry + JSON.stringify(services.warn.mock.calls)).not.toContain(sensitive);
  expect(services.sign).toHaveBeenCalledTimes(failure === "signature" ? 2 : 1);

  services.sign.mockRejectedValueOnce(new Error("Still starting"));
  const resumed = await visit();
  expect(resumed).toContain(`src="https://signed.gamebox.test/${shareId}/"`);
  expect(resumed).not.toContain("Report a problem");
  services.executeCommand.mockResolvedValueOnce({ exitCode: 0, result: '{"status":"unavailable"}' });
  await expect(visit()).rejects.toThrow("not found");
});

it.skipIf(!process.env.GAMEBOX_BROWSER_QA)("retries the public page by clicking its native GET form", async () => {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const origin = "https://public.gamebox.test";
    const path = `/play/${gameId}/${shareId}`;
    let visits = 0;
    services.sign.mockRejectedValueOnce(new Error(sensitive)).mockRejectedValueOnce(new Error(sensitive));
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname !== path) return route.abort();
      visits++;
      const body = await visit().catch(() => undefined);
      return route.fulfill({
        status: body ? 200 : 404,
        contentType: "text/html",
        body: body ?? "<h1>Not found</h1>",
      });
    });
    await page.goto(origin + path);
    services.executeCommand.mockResolvedValueOnce({ exitCode: 0, result: '{"status":"unavailable"}' });
    await page.getByRole("button", { name: "Try again" }).click();
    expect(await page.getByRole("heading").textContent()).toBe("Not found");
    expect(await page.locator("iframe").count()).toBe(0);
    expect(visits).toBe(2);
    expect(services.sign).toHaveBeenCalledTimes(2);
  } finally {
    await browser.close();
  }
});
