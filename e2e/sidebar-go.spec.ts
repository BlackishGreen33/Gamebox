import { expect, test } from "@playwright/test";

import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

test("Go sidebar isolates organizations and persists each user's preferences once", async ({ request, baseURL }) => {
  const workspace = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, gameB, projectA, projectB, anna, ben } = workspace;
  const origin = baseURL!;
  const annaJWT = sessionToken(origin, anna, orgA);
  const benJWT = sessionToken(origin, ben, orgA);
  const outsiderJWT = sessionToken(origin, anna, orgB);
  const change = { gameId: gameA, change: { kind: "pin", value: true } };
  const patch = async (data: object, token = annaJWT, status = 204, headers = {}) => {
    const response = await request.patch("/api/sidebar", {
      data,
      headers: { authorization: `Bearer ${token}`, ...headers },
      maxRedirects: 0,
    });
    expect(response.status(), await response.text()).toBe(status);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    return response;
  };

  try {
    await patch(change, sessionToken(origin, anna), 401);
    await patch(change, sessionToken(origin, anna, orgA, { sts: "pending" }), 401);
    await patch(change, sessionToken(origin, anna, orgA, { exp: 1 }), 401);
    await patch(change, sessionToken(origin, anna, orgA, { azp: "https://elsewhere.test" }), 401);
    await patch(change, sessionToken(origin, anna, orgA, { iss: "https://clerk.other.test" }), 401);
    const [header, claims, signature] = annaJWT.split(".");
    await patch(change, [header, claims, (signature[0] === "A" ? "B" : "A") + signature.slice(1)].join("."), 401);
    await patch(change, annaJWT, 403, { origin: "https://elsewhere.test" });
    await patch({ ...change, orgId: orgA, userId: ben }, outsiderJWT, 404);
    await patch({ ...change, gameId: gameB }, annaJWT, 404);
    await patch({ kind: "archive", id: projectB }, annaJWT, 404);
    expect(
      await (await patch({ gameId: gameA, change: { kind: "project", value: projectB } }, annaJWT, 404)).json(),
    ).toEqual({ error: "Project not found" });
    expect(
      (await db.query("select count(*)::int as count from game_preferences where game_id = $1", [gameA])).rows,
    ).toEqual([{ count: 0 }]);

    const cookieResponse = await request.patch("/api/sidebar", {
      data: change,
      headers: { cookie: `__session=${annaJWT}`, origin },
    });
    expect(cookieResponse.status(), await cookieResponse.text()).toBe(204);
    await patch(change);
    await patch({ gameId: gameA, change: { kind: "unread", value: true } }, benJWT);
    await patch({ kind: "pin", id: projectA, value: true });
    await patch({ kind: "pin", id: projectA, value: true });
    await patch({ kind: "pin", id: projectA, value: false }, benJWT);

    expect(
      (
        await db.query("select user_id, pinned, unread from game_preferences where game_id = $1 order by user_id", [
          gameA,
        ])
      ).rows,
    ).toEqual([
      { user_id: anna, pinned: true, unread: false },
      { user_id: ben, pinned: false, unread: true },
    ]);
    expect((await db.query("select user_id from game_project_pins where project_id = $1", [projectA])).rows).toEqual([
      { user_id: anna },
    ]);

    await patch({ gameId: gameA, change: { kind: "project", value: projectA } });
    await patch({ kind: "archive", id: projectA }, benJWT);
    await patch({ kind: "archive", id: projectA }, benJWT);
    expect((await db.query("select project_id, archived_at from games where id = $1", [gameA])).rows).toEqual([
      { project_id: projectA, archived_at: expect.any(Date) },
    ]);
    await patch({ gameId: gameA, change: { kind: "archive", value: false } }, benJWT);
    await patch({ gameId: gameA, change: { kind: "project", value: null } });
    expect((await db.query("select project_id, archived_at from games where id = $1", [gameA])).rows).toEqual([
      { project_id: null, archived_at: null },
    ]);
    expect((await db.query("select project_id, archived_at from games where id = $1", [gameB])).rows).toEqual([
      { project_id: null, archived_at: null },
    ]);
  } finally {
    await workspace.clean();
  }
});
