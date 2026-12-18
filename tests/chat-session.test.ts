import { afterEach, expect, it, vi } from "vitest";

import { mintGameChatAccessToken, startGameChatSession } from "@/libs/games/chat-actions";

const goWeb = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/libs/go-web", async (load) => ({ ...(await load<typeof import("@/libs/go-web")>()), goWeb }));

const chatId = "12345678-1234-4321-8234-123456789abc";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  goWeb.mockReset();
});

it("authorizes each Start and renew attempt before calling the same Trigger Development branch", async () => {
  vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_test");
  vi.stubEnv("TRIGGER_API_URL", "http://127.0.0.1:1");
  vi.stubEnv("TRIGGER_PREVIEW_BRANCH", "gamebox-vercel");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
  const events: { route: string; branch: string | null; body: unknown }[] = [];
  const trigger = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const route = new URL(request.url).pathname;
    events.push({ route, branch: request.headers.get("x-trigger-branch"), body: await request.json() });
    if (route === "/api/v1/auth/public-tokens") return Response.json({ token: "renewed" });
    const date = "2026-12-19T00:00:00Z";
    return Response.json({
      id: "session_1",
      externalId: chatId,
      type: "chat.agent",
      taskIdentifier: "game-chat",
      tags: [],
      metadata: null,
      closedAt: null,
      closedReason: null,
      expiresAt: null,
      createdAt: date,
      updatedAt: date,
      runId: "run_1",
      publicAccessToken: "first",
      isCached: false,
      pendingVersion: true,
    });
  });
  vi.stubGlobal("fetch", trigger);
  goWeb.mockImplementation(async () => Response.json({ error: "Not Found" }, { status: 404 }));
  await expect(startGameChatSession({ chatId })).rejects.toThrow("Not Found");
  await expect(mintGameChatAccessToken(chatId)).rejects.toThrow("Not Found");
  expect(trigger).not.toHaveBeenCalled();

  goWeb.mockImplementation(async () => new Response(null, { status: 204 }));
  const results = await Promise.all([startGameChatSession({ chatId }), startGameChatSession({ chatId })]);
  expect(results).toEqual(
    Array(2).fill({ sessionId: "session_1", runId: "run_1", publicAccessToken: "first", pendingVersion: true }),
  );
  expect(await mintGameChatAccessToken(chatId)).toBe("renewed");
  expect(events.map(({ route, branch }) => [route, branch])).toEqual([
    ["/api/v1/sessions", "gamebox-vercel"],
    ["/api/v1/sessions", "gamebox-vercel"],
    ["/api/v1/auth/public-tokens", "gamebox-vercel"],
  ]);
  expect(events[0].body).toMatchObject({
    externalId: chatId,
    taskIdentifier: "game-chat",
    triggerConfig: { ttl: "45s", basePayload: { chatId, messages: [], trigger: "preload" } },
  });
  expect(events[1].body).toEqual(events[0].body);
  expect(events[2].body).toEqual({
    scopes: [`read:sessions:${chatId}`, `write:sessions:${chatId}`],
    expirationTime: "1h",
  });
  expect(goWeb).toHaveBeenLastCalledWith(`/api/games/${chatId}/session-access`, {
    method: "POST",
    body: { start: false },
  });
});
