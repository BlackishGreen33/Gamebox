import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, select, where, execute, startGameServer, getSignedPreviewUrl } = vi.hoisted(() => ({
  auth: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  execute: vi.fn(),
  startGameServer: vi.fn(),
  getSignedPreviewUrl: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@/libs/db", async () => ({
  games: (await import("@/libs/db/schema")).games,
  db: { select },
}));
vi.mock("@/libs/daytona/utils", () => ({
  PREVIEW_PORT: 3000,
  PREVIEW_URL_TTL_SECONDS: 3600,
  startGameServer,
}));
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  getIsolationScope: () => ({ setTags: vi.fn() }),
  logger: { fmt: String.raw, info: vi.fn(), warn: vi.fn() },
}));

import { GET } from "@/app/api/games/[id]/preview/route";

const gameId = "12345678-1234-4321-8234-123456789abc";
const orgId = "org_gamebox_test";
const sandboxId = "sandbox_gamebox_test";
const url = "https://gamebox.test/preview?token=fixture";

function preview(id = gameId) {
  return GET(new Request(`http://localhost/api/games/${id}/preview`));
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ userId: "user_gamebox_test", orgId });
  select.mockReturnValue({ from: () => ({ where, execute }) });
  execute.mockResolvedValue([{ sandboxId }]);
  startGameServer.mockResolvedValue({ sandbox: { getSignedPreviewUrl } });
  getSignedPreviewUrl.mockResolvedValue({ url });
});

describe("GET /api/games/:id/preview", () => {
  it("returns 404 before querying the database when there is no active organization", async () => {
    auth.mockResolvedValue({ orgId: null });

    expect((await preview()).status).toBe(404);
    expect(select).not.toHaveBeenCalled();
    expect(startGameServer).not.toHaveBeenCalled();
  });

  it("returns 404 before querying the database for an invalid game ID", async () => {
    expect((await preview("not-a-uuid")).status).toBe(404);
    expect(select).not.toHaveBeenCalled();
  });

  it("returns 404 if the game is absent from the active organization", async () => {
    execute.mockResolvedValue([]);

    const response = await preview();

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Game not found" });
    const [[predicate]] = where.mock.calls;
    const query = new PgDialect().sqlToQuery(predicate);
    expect(query.sql).toContain('"games"."org_id"');
    expect(query.params).toEqual([gameId, orgId]);
    expect(startGameServer).not.toHaveBeenCalled();
  });

  it("returns 409 until the sandbox exists", async () => {
    execute.mockResolvedValue([{ sandboxId: null }]);

    const response = await preview();

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "Game has no sandbox yet",
    });
    expect(startGameServer).not.toHaveBeenCalled();
  });

  it("returns the signed URL with caching disabled", async () => {
    const response = await preview();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ url });
    expect(startGameServer).toHaveBeenCalledWith(sandboxId);
    expect(getSignedPreviewUrl).toHaveBeenCalledWith(3000, 3600);
  });

  it("returns a generic 500 if Daytona fails to start the preview", async () => {
    startGameServer.mockRejectedValue(new Error("Internal sandbox error"));

    const response = await preview();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Preview is unavailable",
    });
  });
});
