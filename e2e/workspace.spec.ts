import { resolve } from "node:path";

import { expect, type Page, type Route, test } from "@playwright/test";
import type { UIMessage, UIMessageChunk } from "ai";

import { messages as copy } from "../src/i18n/messages";
import { gameId, otherId } from "./fixtures/data";
import { mountWorkspace, sandboxOrigin, workspaceOrigin } from "./workspace-fixture";

const en = copy["en-US"];
const gamePath = `/games/${gameId}`;
const chatPath = `/api${gamePath}/chat`;
const previewPath = `/api${gamePath}/preview`;
const versionsPath = `/api${gamePath}/versions`;
const turnsPath = `/fixture/turns/${gameId}`;
const version1 = "1".repeat(64);
const version2 = "2".repeat(64);
const version3 = "3".repeat(64);
const shareId = "00000000-0000-4000-8000-000000000030";

const user: UIMessage = { id: "user", role: "user", parts: [{ type: "text", text: "Make a pinecone game" }] };
const assistant: UIMessage = {
  id: "assistant",
  role: "assistant",
  parts: [
    {
      type: "tool-write_file",
      toolCallId: "initial",
      state: "output-available",
      input: { path: "index.html" },
      output: { status: "changed" },
    },
    { type: "text", text: "Press Pick up to collect a pinecone." },
  ],
};

const prompt = (page: Page) => page.locator("textarea[name=prompt]");
const send = (page: Page) => page.getByRole("button", { name: en.chat.send, exact: true });
const iframe = (page: Page) => page.frameLocator("iframe");
const openLatest = (page: Page) =>
  page.locator("#game-chat-panel").getByRole("button", { name: /^(Play this version|Open current preview)$/ });
const count = (requests: { path: string }[], path: string) =>
  requests.filter((request) => request.path === path).length;

async function changeMode(page: Page, mode: keyof typeof en.composer.modes) {
  await page.getByLabel(en.composer.mode, { exact: true }).click();
  await page.getByRole("option", { name: en.composer.modes[mode], exact: true }).click();
}

function turn(id: string, edits: { toolCallId: string; output: unknown }[]): UIMessageChunk[] {
  return [
    { type: "start", messageId: id },
    { type: "start-step" },
    ...edits.flatMap(({ toolCallId, output }): UIMessageChunk[] => [
      { type: "tool-input-available", toolCallId, toolName: "replace_text", input: { path: "index.html" } },
      { type: "tool-output-available", toolCallId, output },
    ]),
    { type: "text-start", id },
    { type: "text-delta", id, delta: "Try: pick up one pinecone. The score should be 1." },
    { type: "text-end", id },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
}

function mockGame(route: Route, url: URL) {
  if (url.origin !== sandboxOrigin) return;
  if (url.pathname === "/report.js") {
    return route.fulfill({ contentType: "text/javascript", path: resolve("src/libs/games/runtime/report.js") });
  }
  if (url.pathname === "/welcome") {
    return route.fulfill({
      contentType: "text/html",
      body: '<script src="/report.js"></script><script>window.gameboxWelcome = true;</script>',
    });
  }
  return route.fulfill({
    contentType: "text/html",
    body: `<script src="/report.js"></script>
      <button id="start" type="button">Start</button>
      <button id="pick" type="button" disabled>Pick up</button>
      <button id="restart" type="button">Restart</button>
      <output>0</output>
      <script>
        window.gameboxRendered = true;
        let points = 0;
        const score = document.querySelector('output');
        const pick = document.querySelector('#pick');
        document.querySelector('#start').onclick = () => pick.disabled = false;
        pick.onclick = () => score.value = points += ${url.pathname === "/broken" ? 0 : 1};
        document.querySelector('#restart').onclick = () => score.value = points = 0;
      </script>`,
  });
}

function previewResponse(route: Route, revision: string | undefined, pathname: string) {
  return route.fulfill({
    json: {
      url: sandboxOrigin + pathname,
      ...(revision && { versions: { revision, canRestore: true, canPublish: true, checkpointable: false, shareId } }),
    },
  });
}

test("GB-01 only applies the last real change from a finished turn", async ({ page }) => {
  let round = 0;
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) return previewResponse(route, round ? version2 : version1, "/play");
    if (url.pathname === turnsPath) {
      round++;
      const edits = [{ toolCallId: `missing-${round}`, output: { status: "not_modified", reason: "missingText" } }];
      if (round === 2) edits.push({ toolCallId: "fixed", output: { status: "changed", reason: "" } });
      return route.fulfill({ json: { chunks: turn(`reply-${round}`, edits) } });
    }
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  await iframe(page).getByRole("button", { name: "Start", exact: true }).click();
  await iframe(page).getByRole("button", { name: "Pick up" }).click();
  await expect(iframe(page).locator("output")).toHaveText("1");

  await prompt(page).fill("Try an edit that cannot match");
  await send(page).click();
  await page.getByRole("button", { name: /Agent activity.*Failed/ }).click();
  await expect(page.getByText("Text not found", { exact: false })).toBeVisible();
  await expect(openLatest(page)).toHaveCount(0);
  await expect(iframe(page).locator("output")).toHaveText("1");
  expect(count(requests, previewPath)).toBe(1);

  await prompt(page).fill("Try again");
  await send(page).click();
  await expect(iframe(page).locator("output")).toHaveText("0");
  await expect(openLatest(page)).toHaveText(en.preview.playThisVersion);
  expect(count(requests, previewPath)).toBe(2);
});

test("a model output limit is visible live and after reload and the conversation can continue", async ({ page }) => {
  const limit = "The model reached its output limit.";
  let saved: UIMessage | undefined;
  let followUp = false;
  await mountWorkspace(page, {}, (route, url) => {
    if (url.pathname === chatPath) {
      return route.fulfill({
        json: { messages: saved ? [saved] : [], phase: saved ? "turnLimited" : "idle", hasPreview: false },
      });
    }
    if (url.pathname === turnsPath) {
      if (saved) {
        followUp = true;
        return route.fulfill({ json: { chunks: turn("continued", []) } });
      }
      saved = { ...route.request().postDataJSON(), metadata: { gameboxTurnOutcome: "turnLimited" } };
      return route.fulfill({ json: { chunks: [{ type: "finish", finishReason: "length" }] } });
    }
  });
  await page.goto(workspaceOrigin + gamePath);
  await prompt(page).fill("Build the first level");
  await send(page).click();
  const notice = page.getByText(limit, { exact: true }).last();
  await expect(notice).toBeVisible();
  await expect(page.getByText(en.chat.continueAfterFailure, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: en.chat.reconnect })).toHaveCount(0);

  await page.reload();
  await expect(notice).toBeVisible();
  await prompt(page).fill("Start with the controls");
  await send(page).click();
  await expect(page.getByText("Try: pick up one pinecone. The score should be 1.", { exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(followUp).toBe(true);
});

test("a file read leaves the preview closed until the player opens it", async ({ page }) => {
  const chunks: UIMessageChunk[] = [
    { type: "start", messageId: "read-reply" },
    { type: "tool-input-available", toolCallId: "read", toolName: "read_file", input: { path: "index.html" } },
    { type: "tool-output-available", toolCallId: "read", output: { status: "read" } },
    { type: "finish", finishReason: "stop" },
  ];
  const requests = await mountWorkspace(page, {}, (route, url) => {
    if (url.pathname === turnsPath) return route.fulfill({ json: { chunks } });
    if (url.pathname === previewPath) return previewResponse(route, undefined, "/welcome");
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  await prompt(page).fill("Inspect the existing files");
  await send(page).click();
  const open = page.getByRole("button", { name: en.preview.open, exact: true });
  await expect(open).toBeVisible();
  expect(count(requests, previewPath)).toBe(0);
  await open.click();
  const preview = page.getByRole("region", { name: en.preview.title });
  await expect(preview.getByRole("status")).toHaveText(en.preview.notReady);
  await expect(page.getByRole("button", { name: en.preview.hide, exact: true })).toBeVisible();
  expect(count(requests, previewPath)).toBe(1);
});

test("a preview opened after an edit stays open when its template is not ready", async ({ page }) => {
  let round = 0;
  const requests = await mountWorkspace(page, {}, (route, url) => {
    if (url.pathname === turnsPath) {
      round++;
      return route.fulfill({
        json: { chunks: turn(`reply-${round}`, [{ toolCallId: `write-${round}`, output: { status: "changed" } }]) },
      });
    }
    if (url.pathname === previewPath) {
      return round === 1 ? previewResponse(route, undefined, "/welcome") : previewResponse(route, version2, "/play");
    }
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  await prompt(page).fill("Add the game files");
  await send(page).click();
  const preview = page.getByRole("region", { name: en.preview.title });
  await expect(preview.getByRole("status")).toHaveText(en.preview.notReady);
  await expect(page.getByRole("button", { name: en.preview.hide, exact: true })).toBeVisible();
  await expect(openLatest(page)).toHaveCount(0);

  await prompt(page).fill("Finish the game");
  await send(page).click();
  await iframe(page).getByRole("button", { name: "Start", exact: true }).click();
  await iframe(page).getByRole("button", { name: "Pick up" }).click();
  await expect(iframe(page).locator("output")).toHaveText("1");
  await expect(openLatest(page)).toHaveText(en.preview.playThisVersion);
  expect(count(requests, previewPath)).toBe(2);
});

test("retry requests a new preview when the sandbox does not respond", async ({ page }) => {
  await page.clock.install();
  let previewRequests = 0;
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) {
      previewRequests++;
      return previewResponse(route, version1, previewRequests === 1 ? "/stopped" : "/play");
    }
    if (url.origin === sandboxOrigin && url.pathname === "/stopped") {
      return route.fulfill({ status: 400, contentType: "text/html", body: "<p>Sandbox is stopped</p>" });
    }
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  await iframe(page).getByText("Sandbox is stopped").waitFor();
  await page.clock.fastForward(12_001);

  const preview = page.getByRole("region", { name: en.preview.title });
  await expect(preview.getByRole("alert")).toContainText(en.preview.loadTimeout);
  await preview.getByRole("button", { name: en.retry, exact: true }).click();
  await expect(iframe(page).getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expect(preview.getByRole("alert")).toHaveCount(0);
  expect(count(requests, previewPath)).toBe(2);
});

test("GB-02 cancels restore and keeps the captured version through conflicts", async ({ page }) => {
  let outcome = "stale";
  let revision = version2;
  const restores: string[] = [];
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) return previewResponse(route, revision, "/play");
    if (url.pathname === versionsPath) {
      const action = route.request().postDataJSON();
      restores.push(action.revision);
      if (outcome !== "ok") return route.fulfill({ status: 409, json: { error: outcome } });
      revision = version1;
      return route.fulfill({
        json: { versions: { revision, canRestore: true, canPublish: true, checkpointable: false, shareId } },
      });
    }
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  const trigger = page.getByRole("button", { name: en.preview.versionRestore, exact: true });
  const dialog = page.getByRole("dialog", { name: en.preview.versionRestore });
  const cancel = dialog.getByRole("button", { name: en.cancel, exact: true });
  const confirm = dialog.getByRole("button", { name: en.preview.versionRestoreConfirm });
  for (const dismissal of [
    () => cancel.click(),
    () => page.keyboard.press("Escape"),
    () => dialog.getByRole("button", { name: en.close }).click(),
  ]) {
    await trigger.click();
    await expect(cancel).toBeFocused();
    await expect(dialog.getByText(en.preview.versionRestoreDescription)).toBeVisible();
    await dismissal();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  expect(restores).toEqual([]);

  await trigger.click();
  revision = version3;
  await confirm.click();
  await expect(dialog.getByText(en.preview.versionChanged)).toBeVisible();
  expect(restores).toEqual([version2]);
  await cancel.click();

  await trigger.click();
  outcome = "busy";
  await confirm.click();
  await expect(dialog.getByText(en.preview.versionBusy)).toBeVisible();
  expect(restores).toEqual([version2, version3]);
  await cancel.click();

  outcome = "ok";
  await trigger.click();
  await confirm.dblclick();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(assistant.parts[1].type === "text" ? assistant.parts[1].text : "")).toBeVisible();
  expect(restores).toEqual([version2, version3, version3]);
  expect(count(requests, previewPath)).toBe(3);
  await expect(openLatest(page)).toHaveCount(0);
});

async function pasteReference(page: Page, href: string) {
  await prompt(page).evaluate((input, link) => {
    const data = new DataTransfer();
    data.setData("text/plain", link);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, href);
}

test("one message accepts four distinct conversation and message links in total", async ({ page }) => {
  await mountWorkspace(page, {}, (route, url) => {
    if (url.pathname.endsWith("/resolveConversationReference")) return route.fulfill({ json: "Linked chat" });
  });
  await page.goto(workspaceOrigin);
  const link = workspaceOrigin + gamePath;
  const attached = page.getByText("Linked chat", { exact: true });
  await pasteReference(page, link);
  await expect(attached).toHaveCount(1);
  await pasteReference(page, link);
  for (let index = 1; index <= 3; index++) {
    await pasteReference(page, link + "#message-" + index);
    await expect(attached).toHaveCount(index + 1);
  }
  await expect(page.getByText(en.conversations.referenceLimit)).toHaveCount(0);
  await pasteReference(page, link + "#message-4");
  await expect(page.getByText(en.conversations.referenceLimit)).toBeVisible();
  await expect(attached).toHaveCount(4);
});

test("GB-03 appends an example once and switches mode only on request", async ({ page }) => {
  const requests = await mountWorkspace(page, {}, (route, url) => {
    if (url.pathname.endsWith("/resolveConversationReference")) return route.fulfill({ json: "A fixture reference" });
  });
  await page.goto(workspaceOrigin);
  const example = page.getByRole("group", { name: en.home.examples }).getByRole("button").first();
  await example.focus();
  await page.keyboard.press("Enter");
  const suggestion = await prompt(page).inputValue();
  expect(suggestion.length).toBeGreaterThan(0);
  await expect(prompt(page)).toBeFocused();

  await changeMode(page, "chat");
  const idea = "想做一款飛蛾找燈的遊戲，先保留我的點子";
  await prompt(page).fill(idea);
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "hero.glb", mimeType: "model/gltf-binary", buffer: Buffer.from("fixture") });
  await pasteReference(page, workspaceOrigin + gamePath);
  await expect(page.getByText("A fixture reference")).toBeVisible();
  await example.click();
  await example.click();
  await expect(prompt(page)).toHaveValue(idea + "\n\n" + suggestion);
  await expect(page.getByText(en.home.exampleAskHint)).toBeVisible();
  await expect(page.getByLabel(en.composer.mode)).toContainText(en.composer.modes.chat);
  await page.getByRole("button", { name: en.home.exampleSwitchToBuild }).click();
  await expect(page.getByLabel(en.composer.mode)).toContainText(en.composer.modes.build);
  await expect(page.getByText("hero.glb")).toBeVisible();
  await expect(page.getByText("A fixture reference")).toBeVisible();
  await prompt(page).dispatchEvent("keydown", { key: "Enter", isComposing: true });
  expect(requests.map(({ path }) => path)).toEqual(["/fixture/action/resolveConversationReference"]);
});

test("GB-03 retains the touched example in the temporary onboarding draft", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    const requests = await mountWorkspace(page, { onboarding: true });
    await page.addInitScript(() => localStorage.setItem("gamebox:chat-mode", JSON.stringify("chat")));
    await page.goto(workspaceOrigin);
    await prompt(page).fill("Keep the moth and lanterns.");
    const example = page.getByRole("group", { name: en.home.examples }).getByRole("button").first();
    await example.tap();
    const draft = await prompt(page).inputValue();
    await example.tap();
    await expect(prompt(page)).toHaveValue(draft);
    await page.getByRole("button", { name: en.home.exampleSwitchToBuild }).tap();
    await page.getByRole("button", { name: "Choose fixture workspace" }).tap();
    await expect(prompt(page)).toHaveValue(draft);
    await expect(page.getByLabel(en.composer.mode)).toContainText(en.composer.modes.build);
    expect(requests).toHaveLength(0);
  } finally {
    await context.close();
  }
});

test("GB-04 searches by project, shows the full archive result and follows the selected ID", async ({ page }) => {
  const tw = copy["zh-TW"];
  let moveStatus = 204;
  const requests = await mountWorkspace(page, { locale: "zh-TW" }, (route, url) => {
    if (url.pathname === "/api/sidebar") return route.fulfill({ status: moveStatus });
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin);
  await prompt(page).focus();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: tw.sidebar.search });
  const search = dialog.getByRole("combobox");
  await search.fill("你好");
  await expect(dialog.getByRole("option")).toHaveCount(2);
  await expect(dialog.getByRole("option", { name: /你好.*未分組/ })).toBeVisible();
  await search.fill("海岸");
  const archive = dialog.getByRole("option", { name: /一段很長的對話標題.*村子.*已封存/ });
  await expect(archive).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(prompt(page)).toBeFocused();
  await page.keyboard.press("Control+k");
  await search.fill("森林");
  const forestChat = dialog.getByRole("option", { name: "你好 森林", exact: true });
  await expect(forestChat).toBeVisible();
  if ((await forestChat.getAttribute("aria-selected")) !== "true") await page.keyboard.press("ArrowDown");
  await expect(forestChat).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(workspaceOrigin + gamePath);
  expect(requests.filter(({ path }) => path !== chatPath)).toHaveLength(0);

  const moveTo = async (project: string) => {
    await page
      .locator("header")
      .getByRole("button", { name: tw.gameMenu.options.replace("{title}", "你好") })
      .click();
    await page.getByRole("menuitem", { name: tw.conversations.moveToProject }).hover();
    await page.getByRole("menuitem", { name: project, exact: true }).click();
  };
  const openSearchFromSidebar = async () => {
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByRole("button", { name: tw.sidebar.search, exact: true }).click();
    await search.fill("你好");
  };
  await moveTo("海岸");
  await openSearchFromSidebar();
  const moved = dialog.getByRole("option", { name: "你好 海岸", exact: true });
  await expect(moved).toBeVisible();
  await page.keyboard.press("Escape");
  moveStatus = 500;
  await moveTo("森林");
  await expect.poll(() => count(requests, "/api/sidebar")).toBe(2);
  await openSearchFromSidebar();
  await expect(moved).toBeVisible();
});

test("GB-04 uses the same results in the touch drawer", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    const tw = copy["zh-TW"];
    await mountWorkspace(page, { locale: "zh-TW" });
    await page.goto(workspaceOrigin);
    await page.getByRole("button", { name: tw.sidebar.toggle }).tap();
    await page.getByRole("button", { name: tw.sidebar.search, exact: true }).tap();
    const dialog = page.getByRole("dialog", { name: tw.sidebar.search });
    await dialog.getByRole("combobox").fill("你好");
    await expect(dialog.getByRole("option")).toHaveCount(2);
    await dialog.getByRole("option", { name: /你好.*未分組/ }).tap();
    await expect(page).toHaveURL(`${workspaceOrigin}/games/${otherId}`);
  } finally {
    await context.close();
  }
});

test("GB-05 gives a conversation with no game the entire work area at six widths", async ({ page }, testInfo) => {
  const requests = await mountWorkspace(page, {
    messages: [user, { ...assistant, parts: [{ type: "text", text: "A pinecone." }] }],
  });
  await page.goto(workspaceOrigin + gamePath);
  for (const width of [390, 767, 768, 820, 1024, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await expect
      .poll(() =>
        prompt(page).evaluate((input) => {
          const form = input.closest("form")!.getBoundingClientRect();
          const area = document.querySelector('[data-slot="sidebar-inset"]')!.getBoundingClientRect();
          return Math.abs(Math.min(area.width, 768) - form.width - 32);
        }),
      )
      .toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 768) await page.screenshot({ path: testInfo.outputPath("768-no-preview.png") });
  }
  expect(count(requests, previewPath)).toBe(0);
});

test("workbench search and mobile navigation return focus without submitting a composing draft", async ({ page }) => {
  const tw = copy["zh-TW"];
  const requests = await mountWorkspace(page, { locale: "zh-TW" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(workspaceOrigin);
  await prompt(page).fill("先保留這個草稿");
  await prompt(page).dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true });
  await expect(prompt(page)).toBeFocused();
  expect(count(requests, "/fixture/action/createGame")).toBe(0);

  const search = page.getByRole("dialog", { name: tw.sidebar.search });
  await page.keyboard.press("Control+k");
  await expect(search.getByRole("combobox")).toBeFocused();
  const box = (await search.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(720);
  await search.getByRole("combobox").fill("no matching title");
  await expect(search.getByText(tw.sidebar.searchEmpty)).toBeVisible();
  expect((await search.boundingBox())!.y).toBeCloseTo(box.y);
  await page.keyboard.press("Escape");
  await expect(prompt(page)).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.getByRole("button", { name: tw.sidebar.toggle, exact: true });
  await expect(toggle).toHaveAttribute("aria-haspopup", "dialog");
  await toggle.press("Enter");
  const drawer = page.getByRole("dialog", { name: tw.sidebar.title, exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveCSS("transition-duration", "0s");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(prompt(page)).toHaveValue("先保留這個草稿");
  await page.locator("html").evaluate((element) => (element.style.fontSize = "125%"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("the project guide opens in a new tab and keeps the draft and live preview", async ({ page, baseURL }) => {
  await page
    .context()
    .route(workspaceOrigin + "/project-guide", (route) =>
      route.fulfill({ status: 302, headers: { location: new URL("/project-guide", baseURL).href } }),
    );
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) return previewResponse(route, version1, "/play");
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(workspaceOrigin + gamePath);
  const frame = iframe(page);
  await frame.getByRole("button", { name: "Start", exact: true }).click();
  await frame.getByRole("button", { name: "Pick up" }).click();
  await prompt(page).fill("A draft for the next turn");
  const previousRequests = requests.slice();

  const trigger = page.getByRole("link", { name: /About Gamebox/ });
  const opened = page.waitForEvent("popup");
  await trigger.press("Enter");
  const guide = await opened;
  await expect(guide).toHaveURL(/\/project-guide$/);
  await expect(guide).toHaveTitle(en.projectGuide.title);
  await expect(guide.getByRole("heading", { name: en.projectGuide.title, exact: true })).toBeVisible();
  await expect(guide.locator("#memory")).toContainText(en.projectGuide.referencesBody);
  const architecture = guide.getByRole("figure", { name: en.projectGuide.architecture });
  await expect(architecture.getByRole("img", { name: en.projectGuide.mapAlt })).toBeVisible();
  for (const service of [
    "Vercel Web",
    "Go API",
    "Node SDK",
    "Trigger.dev",
    "Development",
    "gamebox-vercel",
    "Alibaba Cloud Worker",
    "Clerk",
    "Neon Postgres",
    "Daytona",
  ]) {
    await expect(architecture.getByText(service, { exact: true }).filter({ visible: true })).toBeVisible();
  }
  for (const flow of ["build", "resume", "play", "all"] as const) {
    const button = architecture.getByRole("button", { name: en.projectGuide[flow], exact: true });
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(architecture.getByRole("button", { pressed: true })).toHaveCount(1);
    await expect(architecture.locator("figcaption")).toHaveText(
      flow === "all" ? en.projectGuide.description : en.projectGuide[`${flow}Text`],
    );
  }
  await guide.close();
  await expect(trigger).toBeFocused();
  await expect(prompt(page)).toHaveValue("A draft for the next turn");
  await expect(frame.locator("output")).toHaveText("1");
  expect(requests).toEqual(previousRequests);
});

for (const locale of ["zh-CN", "zh-TW"] as const) {
  test(`the mobile project guide is available in ${locale}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const messages = copy[locale];
      await context.addCookies([{ name: "gamebox-language", value: locale, url: baseURL! }]);
      await context.route(workspaceOrigin + "/project-guide", (route) =>
        route.fulfill({ status: 302, headers: { location: new URL("/project-guide", baseURL).href } }),
      );
      await mountWorkspace(page, { locale });
      await page.goto(workspaceOrigin);
      const sidebar = page.getByRole("button", { name: messages.sidebar.toggle, exact: true });
      await sidebar.tap();
      const trigger = page.getByRole("link", { name: new RegExp(messages.projectGuide.title) });
      expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const opened = page.waitForEvent("popup");
      await trigger.tap();
      const guide = await opened;
      await expect(guide.getByRole("heading", { name: messages.projectGuide.title, exact: true })).toBeVisible();
      await expect(guide).toHaveTitle(`${messages.projectGuide.title} | Gamebox`);
      await expect(
        guide.getByText(messages.projectGuide.workerTitle, { exact: true }).filter({ visible: true }),
      ).toBeVisible();
      await guide.getByRole("button", { name: messages.projectGuide.play, exact: true }).tap();
      await expect(guide.locator("figcaption")).toHaveText(messages.projectGuide.playText);
      await guide.getByRole("link", { name: messages.projectGuide.tabMemory, exact: true }).tap();
      await expect(guide.getByRole("heading", { name: messages.projectGuide.memory })).toBeInViewport();
      await expect(guide.getByText(messages.projectGuide.shortBody)).toBeVisible();
      await expect(guide.getByText(messages.projectGuide.longBody)).toBeVisible();
      await expect(guide.locator("#memory")).toContainText(messages.projectGuide.referencesBody);
      await expect(guide.getByText(messages.projectGuide.shares)).toBeVisible();
      expect(await guide.locator("html").evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(390);
      await guide.close();
      await page.keyboard.press("Escape");
      await expect(sidebar).toBeFocused();
    } finally {
      await context.close();
    }
  });
}

test("desktop sidebar exposes only the project actions on hover and anchors the conversation menu", async ({
  page,
}) => {
  await mountWorkspace(page, { locale: "zh-TW" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto(workspaceOrigin);
  await page.locator("html").evaluate((html) => html.classList.add("dark"));
  const tw = copy["zh-TW"];
  const transparent = "rgba(0, 0, 0, 0)";
  const toggle = page.getByRole("button", { name: tw.sidebar.toggle, exact: true });
  const newGame = page.getByRole("link", { name: tw.sidebar.newGame, exact: true });
  const project = page.getByRole("button", { name: "森林", exact: true });
  const newChat = page.getByRole("link", { name: tw.conversations.newProjectChat.replace("{title}", "森林") });
  const projectMenu = page.getByRole("button", { name: tw.conversations.projectOptions.replace("{title}", "森林") });
  const child = page.locator(`a[href="${gamePath}"]`);
  await expect(toggle).toHaveCSS("background-color", transparent);
  await expect(newGame).toHaveCSS("background-color", transparent);
  await expect(newChat).toHaveCSS("opacity", "0");
  await project.hover();
  await expect(project).toHaveCSS("background-color", transparent);
  await expect(newChat).toHaveCSS("opacity", "1");
  await expect(projectMenu).toHaveCSS("opacity", "1");
  const row = (await project.boundingBox())!;
  for (const action of [newChat, projectMenu]) {
    const button = (await action.boundingBox())!;
    expect(Math.abs(button.y + button.height / 2 - (row.y + row.height / 2))).toBeLessThan(1);
  }
  await child.hover();
  await expect(projectMenu).toHaveCSS("opacity", "0");
  const unfiled = page.locator(`a[href="/games/${otherId}"]`);
  await unfiled.hover();
  const menuButton = unfiled.locator("..").getByRole("button");
  await menuButton.click();
  const menu = page.getByRole("menu");
  await expect(menu).toHaveAttribute("data-side", "top");
  const anchor = (await menuButton.boundingBox())!;
  const popup = (await menu.boundingBox())!;
  expect(Math.abs(anchor.x + anchor.width - (popup.x + popup.width))).toBeLessThan(8);
  expect(anchor.y - (popup.y + popup.height)).toBeCloseTo(4, 0);
  await page.keyboard.press("Escape");
  await expect(menuButton).toBeFocused();
});

test("GB-05 resizes across the game iframe without interrupting play", async ({ page }) => {
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) return previewResponse(route, version1, "/play");
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto(workspaceOrigin + gamePath);
  await openLatest(page).click();
  const frame = iframe(page);
  const pick = frame.getByRole("button", { name: "Pick up" });
  const score = frame.locator("output");
  await frame.getByRole("button", { name: "Start", exact: true }).click();
  await pick.click();
  await expect(score).toHaveText("1");
  const checkToolbar = async () => {
    const share = page.getByRole("button", { name: en.preview.gameShare, exact: true });
    const feedback = page.getByRole("button", { name: en.preview.feedback, exact: true });
    await expect(share).toBeVisible();
    await expect(feedback).toBeEnabled();
    const shareBox = (await share.boundingBox())!;
    const feedbackBox = (await feedback.boundingBox())!;
    expect(Math.abs(shareBox.y + shareBox.height / 2 - (feedbackBox.y + feedbackBox.height / 2))).toBeLessThan(1);
    expect(shareBox.x + shareBox.width).toBeLessThanOrEqual(feedbackBox.x);
  };
  await checkToolbar();

  await page.setViewportSize({ width: 1280, height: 850 });
  const grip = page.getByRole("separator", { name: en.preview.resize });
  const chat = page.locator("#game-chat-panel");
  const chatWidth = () => chat.evaluate((panel) => panel.getBoundingClientRect().width);
  const gripCenter = async () => {
    await expect(grip).toBeVisible();
    const box = (await grip.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const hitTargets = (point: { x: number; y: number }) =>
    page.evaluate(
      ({ x, y }) => ({
        grip: Boolean(document.elementFromPoint(x, y)?.closest('[role="separator"]')),
        game: document.elementFromPoint(x + 18, y)?.tagName === "IFRAME",
      }),
      point,
    );
  await expect.poll(async () => hitTargets(await gripCenter())).toEqual({ grip: true, game: true });

  const drag = async (offset: number) => {
    const { x, y } = await gripCenter();
    const before = await chatWidth();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + offset, y);
    await page.mouse.up();
    await expect.poll(async () => Math.round((await chatWidth()) - before)).toBe(offset);
  };
  await drag(110);
  const afterRelease = await chatWidth();
  await page.mouse.move(1100, 400);
  expect(await chatWidth()).toBe(afterRelease);
  await expect(score).toHaveText("1");
  await pick.click();
  await expect(score).toHaveText("2");

  const touch = await page.context().newCDPSession(page);
  const touchPoint = await gripCenter();
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] });
  await expect.poll(() => hitTargets(touchPoint)).toMatchObject({ game: false });
  await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await touch.detach();
  await expect.poll(() => hitTargets(touchPoint)).toEqual({ grip: true, game: true });
  await pick.click();
  await expect(score).toHaveText("3");

  const point = await gripCenter();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect.poll(() => hitTargets(point)).toMatchObject({ game: false });
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(() => hitTargets(point)).toEqual({ grip: true, game: true });
  await page.mouse.up();
  await pick.click();
  await expect(score).toHaveText("4");

  await drag(-110);
  const beforeKeyboard = await chatWidth();
  await grip.press("ArrowRight");
  await expect.poll(chatWidth).toBeGreaterThan(beforeKeyboard);
  await drag(110);
  await frame.getByRole("button", { name: "Restart" }).click();
  await expect(score).toHaveText("0");

  await page.getByRole("button", { name: en.preview.hide, exact: true }).click();
  await expect(score).toBeHidden();
  await page.getByRole("button", { name: en.preview.open, exact: true }).click();
  await expect(score).toBeVisible();
  const availableWidth = () => page.locator('[data-slot="sidebar-inset"]').evaluate((node) => node.clientWidth);
  await page.setViewportSize({ width: 1055, height: 850 });
  await expect.poll(availableWidth).toBe(799);
  await expect(grip).toBeHidden();
  await expect(score).toHaveText("0");
  await page.setViewportSize({ width: 1056, height: 850 });
  await expect.poll(availableWidth).toBe(800);
  await expect(grip).toBeVisible();
  await checkToolbar();
  await pick.click();
  await expect(score).toHaveText("1");
  expect(count(requests, previewPath)).toBe(1);
  expect(count(requests, "/play")).toBe(1);
});

for (const width of [390, 1280]) {
  test(`GB-09 and GB-10 repeat the failed playtest action at ${width}px`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width, height: 820 },
      hasTouch: width === 390,
      isMobile: width === 390,
    });
    try {
      const page = await context.newPage();
      let fixed = false;
      const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
        if (url.pathname === previewPath) {
          return previewResponse(route, fixed ? version3 : version2, fixed ? "/play" : "/broken");
        }
        if (url.pathname === turnsPath) {
          fixed = true;
          return route.fulfill({
            json: { chunks: turn("fixed-response", [{ toolCallId: "fixed", output: { status: "changed" } }]) },
          });
        }
        return mockGame(route, url);
      });
      await page.goto(workspaceOrigin + gamePath);
      const activation = width === 390 ? "tap" : "click";
      if (width === 390) {
        await expect(openLatest(page)).toBeVisible();
        expect(count(requests, previewPath)).toBe(0);
      }
      await openLatest(page)[activation]();
      await expect(page.getByRole("region", { name: en.preview.title })).toBeFocused();
      await iframe(page).getByRole("button", { name: "Start", exact: true })[activation]();
      await iframe(page).getByRole("button", { name: "Pick up" })[activation]();
      await expect(iframe(page).locator("output")).toHaveText("0");
      if (width === 390) await page.getByRole("button", { name: en.preview.chatTab, exact: true }).tap();
      await prompt(page).fill("Keep the controls.");
      if (width === 390) await page.getByRole("button", { name: en.preview.tab, exact: true }).tap();
      const feedback = page.getByRole("button", { name: en.preview.feedback, exact: true });
      await feedback[activation]();
      await expect(prompt(page)).toBeFocused();
      await expect(prompt(page)).toHaveValue(new RegExp(`^Keep the controls\\.\\s+Playtest feedback \\(.*${version2}`));
      const original = await prompt(page).inputValue();
      if (width === 390) await page.getByRole("button", { name: en.preview.tab, exact: true }).tap();
      await feedback[activation]();
      await expect(prompt(page)).toHaveValue(original);
      expect(count(requests, turnsPath)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath("feedback-draft.png") });
      await prompt(page).fill(original + " I expected the score to become 1 after picking up one pinecone.");
      await send(page)[activation]();
      await expect(openLatest(page)).toBeVisible();
      if (width === 390) expect(count(requests, previewPath)).toBe(1);
      await openLatest(page)[activation]();
      await iframe(page).getByRole("button", { name: "Start", exact: true })[activation]();
      await iframe(page).getByRole("button", { name: "Pick up" })[activation]();
      await expect(iframe(page).locator("output")).toHaveText("1");
      await page.screenshot({ path: testInfo.outputPath("fixed-score.png") });
      if (width === 390) {
        await page.getByRole("button", { name: en.preview.chatTab, exact: true }).tap();
        await openLatest(page).tap();
      } else {
        await page.getByRole("button", { name: en.preview.hide, exact: true }).click();
        await openLatest(page).click();
      }
      expect(count(requests, previewPath)).toBe(2);
      expect(count(requests, turnsPath)).toBe(1);
      await expect(iframe(page).locator("output")).toHaveText("1");
      await iframe(page).getByRole("button", { name: "Restart" })[activation]();
      await expect(iframe(page).locator("output")).toHaveText("0");
    } finally {
      await context.close();
    }
  });
}

test("GB-10 rejects foreign frame events and keeps queued drafts locked", async ({ page }) => {
  const requests = await mountWorkspace(page, { messages: [user, assistant], hasPreview: true }, (route, url) => {
    if (url.pathname === previewPath) return previewResponse(route, undefined, "/play");
    if (url.pathname === turnsPath) return route.fulfill({ json: { chunks: turn("later", []), delay: 10_000 } });
    if (url.pathname.startsWith("/fixture/stop/")) return route.fulfill({ status: 204 });
    return mockGame(route, url);
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(workspaceOrigin + gamePath);
  const feedback = page.getByRole("button", { name: en.preview.feedback, exact: true });
  await expect(feedback).toBeEnabled();
  await page.evaluate((origin) => {
    const data = { type: "game-status", startup: "rendered", error: {} };
    window.dispatchEvent(new MessageEvent("message", { source: window, origin, data }));
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")?.contentWindow,
        origin: "https://elsewhere.gamebox.test",
        data,
      }),
    );
  }, sandboxOrigin);
  await expect(page.getByText(en.preview.runtimeError)).toHaveCount(0);
  const sensitive = "https://fake.gamebox.test/?signature=fixture-secret";
  await iframe(page)
    .locator("body")
    .evaluate(
      (_, source) =>
        window.dispatchEvent(
          new ErrorEvent("error", {
            message: "fixture-secret",
            filename: source,
            error: new Error("fixture-secret"),
          }),
        ),
      sensitive,
    );
  await expect(page.getByText(en.preview.runtimeError)).toBeVisible();
  await feedback.click();
  await expect(prompt(page)).toHaveValue(/unknown version.*\s+The game reported a runtime error/);
  expect(await prompt(page).inputValue()).not.toContain("fixture-secret");
  expect(await page.evaluate(() => JSON.stringify(window.gameboxLogs))).not.toContain("fixture-secret");
  await send(page).click();
  await page.getByRole("button", { name: en.chat.stop }).waitFor();
  await prompt(page).fill("Wait for this follow-up");
  await page.getByRole("button", { name: en.chat.queueFollowUp }).click();
  await expect(feedback).toBeDisabled();
  await expect(prompt(page)).toHaveValue("Wait for this follow-up");
  await page.getByRole("button", { name: en.chat.stop }).click();
  await expect(prompt(page)).toHaveValue("Wait for this follow-up");
  expect(count(requests, turnsPath)).toBe(1);
  expect(requests.find(({ path }) => path === turnsPath)?.body).not.toContain("fixture-secret");
});
