import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

test("Next pages, sidebar reads and project changes use the scoped Go workspace", async ({
  request,
  page,
  baseURL,
}) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, gameB, projectA, projectB, anna, ben } = fixture;
  const origin = baseURL!;
  const headers = (org?: string, user = anna) => ({ authorization: `Bearer ${sessionToken(origin, user, org)}` });
  const older = randomUUID();
  const history = [
    {
      id: "read",
      role: "assistant",
      metadata: { gameboxTurnOutcome: "idle" },
      parts: [
        { type: "text", text: "Visible fixture conversation" },
        {
          type: "tool-read_file",
          toolCallId: "read-1",
          state: "output-available",
          input: { path: "scene.js", private: "unprojected input" },
          output: { status: "read", content: "unprojected file content" },
        },
      ],
    },
  ];
  try {
    await db.query(
      "insert into games (id, org_id, title, created_at, archived_at) values ($1, $2, 'Older archived game', now() - interval '1 day', now())",
      [older, orgA],
    );
    await db.query(
      "update games set project_id = $2, messages = $3, sandbox_id = 'fixture-sandbox', chat_access_token = 'demo' where id = $1",
      [gameA, projectA, JSON.stringify(history)],
    );
    await db.query("insert into game_preferences (game_id, user_id, pinned, unread) values ($1, $2, true, true)", [
      gameA,
      anna,
    ]);

    const list = await request.get("/api/workspace", { headers: headers(orgA) });
    expect(list.status(), await list.text()).toBe(200);
    expect(list.headers()["cache-control"]).toBe("private, no-store");
    expect(await list.json()).toEqual({
      games: [
        { id: gameA, title: "Game A", projectId: projectA, archived: false, pinned: true, unread: true },
        { id: older, title: "Older archived game", projectId: null, archived: true, pinned: false, unread: false },
      ],
      projects: [{ id: projectA, title: "Project A", pinned: false }],
    });
    const second = await request.get("/api/workspace", { headers: headers(orgA, ben) });
    expect((await second.json()).games[0]).toMatchObject({ pinned: false, unread: false });
    expect(await (await request.get("/api/workspace", { headers: headers() })).json()).toEqual({
      games: [],
      projects: [],
    });
    expect((await request.get(`/api/games/${gameB}`, { headers: headers(orgA) })).status()).toBe(404);
    expect((await request.get("/api/games/invalid-id", { headers: headers(orgA) })).status()).toBe(404);
    expect((await request.get(`/api/games/${gameA}`, { headers: headers(orgB) })).status()).toBe(404);
    const detail = await request.get(`/api/games/${gameA}`, { headers: headers(orgA) });
    expect(detail.status(), await detail.text()).toBe(200);
    expect(await detail.json()).toEqual({
      id: gameA,
      title: "Game A",
      forkedFromId: null,
      hasPreview: true,
      messages: [
        {
          ...history[0],
          parts: [
            history[0].parts[0],
            { ...history[0].parts[1], input: { path: "scene.js" }, output: { status: "read" } },
          ],
        },
      ],
    });

    const project = (data: object, org = orgA) => request.post("/api/projects", { data, headers: headers(org) });
    expect((await project({ kind: "create", title: " " })).status()).toBe(400);
    expect((await project({ kind: "create", title: "🎮".repeat(41) })).status()).toBe(400);
    expect((await project({ kind: "create", title: "  A new project  " })).status()).toBe(204);
    expect((await project({ kind: "rename", id: projectB, title: "Wrong workspace" })).status()).toBe(404);
    expect((await project({ kind: "rename", id: projectA, title: "Renamed project" })).status()).toBe(204);
    expect((await project({ kind: "remove", id: projectA })).status()).toBe(204);
    expect((await db.query("select project_id from games where id = $1", [gameA])).rows).toEqual([
      { project_id: null },
    ]);

    const rename = (title: string) => request.patch(`/api/games/${gameA}`, { data: { title }, headers: headers(orgA) });
    const before = (await db.query("select updated_at from games where id = $1", [gameA])).rows;
    expect(await (await rename(" \ufeff ")).json()).toEqual({ changed: false });
    expect(await (await rename("  Game A  ")).json()).toEqual({ changed: false });
    expect((await db.query("select updated_at from games where id = $1", [gameA])).rows).toEqual(before);
    expect(await (await rename(" 繁".padEnd(90, "字"))).json()).toEqual({ changed: true });
    expect((await db.query("select title from games where id = $1", [gameA])).rows).toEqual([
      { title: `繁${"字".repeat(78)}…` },
    ]);
    expect(await (await rename("Game A")).json()).toEqual({ changed: true });

    await page.route("https://**/*", (route) => route.abort());
    await page.route("**/api/games/*/preview", (route) => route.fulfill({ status: 409, json: {} }));
    await page.route("**/api/games/*/chat", (route) => route.fulfill({ status: 404, json: { error: "Fixture" } }));
    await page.context().addCookies([
      { name: "__session", value: sessionToken(origin, anna, orgA), url: origin },
      { name: "__client_uat", value: String(Math.floor(Date.now() / 1000) - 30), url: origin },
    ]);
    await page.goto(`/games/${gameA}`);
    await expect(page.getByText("Visible fixture conversation")).toBeVisible();
    await expect(page.getByText("unprojected file content")).toHaveCount(0);
    await page.getByRole("button", { name: "Options for Game A", exact: true }).last().click();
    await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Renamed through Next");
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("link", { name: "Renamed through Next" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: "Renamed through Next" })).toBeVisible();

    await page.context().addCookies([{ name: "__session", value: sessionToken(origin, anna), url: origin }]);
    await page.goto("/");
    await expect(page.getByText("Create or select a workspace to start a game.")).toBeVisible();
  } finally {
    await fixture.clean();
  }
});
