import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

test("the preview reports a rendered game after startup and supports restarting it", async ({ page }) => {
  const app = "https://workspace.gamebox.test";
  const sandbox = "https://sandbox.gamebox.test";
  const reporter = fileURLToPath(new URL("../src/libs/games/runtime/report.js", import.meta.url));

  await page.route(`${app}/`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<iframe title="Game preview" src="${sandbox}/welcome"></iframe>`,
    }),
  );
  await page.route(`${sandbox}/report.js`, (route) =>
    route.fulfill({ contentType: "text/javascript", path: reporter }),
  );
  await page.route(`${sandbox}/welcome`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script src="/report.js"></script><script>
        window.gameboxWelcome = true;
        window.gameboxPeakTriangles = 12;
      </script>`,
    }),
  );
  await page.route(`${sandbox}/play`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script src="/report.js"></script>
        <canvas width="32" height="32"></canvas>
        <button id="start">Start</button>
        <button id="point" disabled>Score a point</button>
        <button id="restart" disabled>Restart</button>
        <output id="score">0</output>
        <script>
          const canvas = document.querySelector("canvas").getContext("2d");
          const start = document.querySelector("#start");
          const point = document.querySelector("#point");
          const restart = document.querySelector("#restart");
          const score = document.querySelector("#score");
          let points = 0;
          function draw() {
            canvas.fillStyle = points ? "green" : "black";
            canvas.fillRect(0, 0, 32, 32);
            score.value = points;
          }
          start.onclick = () => requestAnimationFrame(() => {
            draw();
            window.gameboxRendered = true;
            point.disabled = restart.disabled = false;
          });
          point.onclick = () => { points += 1; draw(); };
          restart.onclick = () => { points = 0; draw(); };
        </script>`,
    }),
  );

  const readStatus = () =>
    page.evaluate((origin) => {
      const frame = document.querySelector("iframe")?.contentWindow;
      if (!frame) throw new Error("Game preview iframe is missing");
      return new Promise((resolve) => {
        function onMessage(event: MessageEvent) {
          if (event.origin !== origin || event.source !== frame || event.data?.type !== "game-status") return;
          window.removeEventListener("message", onMessage);
          resolve(event.data);
        }
        window.addEventListener("message", onMessage);
        frame.postMessage({ type: "game-ping" }, origin);
      });
    }, sandbox);

  await page.goto(app);
  expect(await readStatus()).toMatchObject({ startup: "welcome", peakTriangles: 12, error: null });

  await page.locator("iframe").evaluate((frame, url) => frame.setAttribute("src", url), `${sandbox}/play`);
  const game = page.frameLocator("iframe");
  const start = game.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeVisible();
  expect(await readStatus()).toMatchObject({ startup: "waiting", error: null });

  const point = game.getByRole("button", { name: "Score a point" });
  const score = game.locator("output");
  await start.click();
  await expect(point).toBeEnabled();
  expect(await readStatus()).toMatchObject({ startup: "rendered", error: null });
  await point.click();
  await expect(score).toHaveText("1");
  await game.getByRole("button", { name: "Restart" }).click();
  await expect(score).toHaveText("0");
});
