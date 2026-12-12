import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, select, where, execute, getSandbox, executeCommand, getSignedPreviewUrl } = vi.hoisted(() => ({
  auth: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  execute: vi.fn(),
  getSandbox: vi.fn(),
  executeCommand: vi.fn(),
  getSignedPreviewUrl: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@/libs/db", async () => ({
  games: (await import("@/libs/db/schema")).games,
  db: { select },
}));
vi.mock("@/libs/db/client", () => ({ db: {}, games: {} }));
vi.mock("@/libs/daytona/client", () => ({ getDaytona: () => ({ get: getSandbox }) }));
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  getIsolationScope: () => ({ setTags: vi.fn() }),
  logger: { fmt: String.raw, info: vi.fn(), warn: vi.fn() },
}));

import { GET } from "@/app/api/games/[id]/preview/route";
import { POST } from "@/app/api/games/[id]/versions/route";

const gameId = "12345678-1234-4321-8234-123456789abc";
const orgId = "org_gamebox_test";
const sandboxId = "sandbox_gamebox_test";
const url = "https://gamebox.test/preview?token=fixture";
const versions = { revision: "a".repeat(64), canRestore: true, canPublish: false, shareId: null, checkpointable: true };

function sandboxResult(command: string) {
  if (command.startsWith("python3 - ")) return { exitCode: 0, result: JSON.stringify({ status: "ok", versions }) };
  return { exitCode: 0, result: "reused" };
}

async function preview(id = gameId) {
  return GET(new Request(`http://localhost/api/games/${id}/preview`));
}

function restoreVersion(revision = versions.revision, origin = "same-origin") {
  return POST(
    new Request(`http://localhost/api/games/${gameId}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": origin },
      body: JSON.stringify({ action: "restore", revision }),
    }),
    { params: Promise.resolve({ id: gameId }) },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ userId: "user_gamebox_test", orgId });
  select.mockReturnValue({ from: () => ({ where, execute }) });
  execute.mockResolvedValue([{ sandboxId }]);
  getSandbox.mockResolvedValue({ id: sandboxId, state: "started", process: { executeCommand }, getSignedPreviewUrl });
  executeCommand.mockImplementation(async (command: string) => sandboxResult(command));
  getSignedPreviewUrl.mockResolvedValue({ url });
});

describe("GET /api/games/:id/preview", () => {
  it("returns 404 before querying the database when there is no active organization", async () => {
    auth.mockResolvedValue({ orgId: null });

    expect((await preview()).status).toBe(404);
    expect(select).not.toHaveBeenCalled();
    expect(getSandbox).not.toHaveBeenCalled();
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
    expect(getSandbox).not.toHaveBeenCalled();
  });

  it("returns 409 until the sandbox exists", async () => {
    execute.mockResolvedValue([{ sandboxId: null }]);

    const response = await preview();

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "Game has no sandbox yet",
    });
    expect(getSandbox).not.toHaveBeenCalled();
  });

  it("signs while checking the running server and returns the URL only when ready", async () => {
    const health = Promise.withResolvers<{ exitCode: number; result: string }>();
    executeCommand.mockReturnValueOnce(health.promise);
    const returned = vi.fn();
    const pending = preview().then((response) => {
      returned();
      return response;
    });

    try {
      await vi.waitFor(() => expect(getSignedPreviewUrl).toHaveBeenCalledWith(3000, 3600));
      expect(returned).not.toHaveBeenCalled();
    } finally {
      health.resolve({ exitCode: 0, result: "reused" });
    }

    const response = await pending;

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ url: `${url}&revision=${versions.revision}`, versions });
    expect(getSandbox).toHaveBeenCalledWith(sandboxId);
  });

  it("starts and checks the server in one call before retrying a failed signature", async () => {
    executeCommand.mockResolvedValueOnce({ exitCode: 0, result: "" });
    getSignedPreviewUrl.mockRejectedValueOnce(new Error("Port unavailable"));

    const response = await preview();

    expect(response.status).toBe(200);
    expect(executeCommand).toHaveBeenCalledTimes(2);
    expect(executeCommand.mock.calls[0][0]).toContain("ThreadingHTTPServer");
    expect(getSignedPreviewUrl).toHaveBeenCalledTimes(2);
    expect(getSignedPreviewUrl.mock.invocationCallOrder[1]).toBeGreaterThan(executeCommand.mock.invocationCallOrder[0]);
  });

  it("returns a generic 500 if Daytona fails to start the preview", async () => {
    executeCommand.mockResolvedValueOnce({ exitCode: 1, result: "Internal sandbox error" });

    const response = await preview();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Preview is unavailable",
    });
  });
});

describe("POST /api/games/:id/versions", () => {
  it("rejects cross-site requests and invalid revisions without contacting Daytona", async () => {
    expect((await restoreVersion(versions.revision, "cross-site")).status).toBe(403);
    expect((await restoreVersion("invalid")).status).toBe(400);
    expect(getSandbox).not.toHaveBeenCalled();
  });

  it("requires the active organization to own the game before changing files", async () => {
    execute.mockResolvedValueOnce([]);
    expect((await restoreVersion()).status).toBe(404);
    expect(getSandbox).not.toHaveBeenCalled();
  });

  it("reports a stale restore without retrying against a different revision", async () => {
    executeCommand.mockResolvedValueOnce({ exitCode: 0, result: '{"status":"stale"}' });
    const response = await restoreVersion();
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "stale" });
    expect(executeCommand).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(`restore ${versions.revision}`),
      undefined,
      undefined,
      40,
    );
  });
});
