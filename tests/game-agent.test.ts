import { setImmediate } from "node:timers/promises";

import { mockChatAgent } from "@trigger.dev/sdk/ai/test";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";

import { gameChat } from "@/trigger/chat";

let html: string;
let model: MockLanguageModelV4;

vi.mock("@/libs/billing/ledger", () => ({ chargeStep: vi.fn(), hasCreditsToBuild: vi.fn() }));
vi.mock("@/libs/billing/pricing", () => ({ getModelRates: () => undefined, priceStep: vi.fn() }));
vi.mock("@/libs/games/chat-store", () => ({
  loadGameMessages: () => [],
  loadGameOrgId: vi.fn(),
  saveGameMessages: vi.fn(),
  saveGameTurn: vi.fn(),
}));
vi.mock("@/libs/games/models", () => ({ getGameModel: () => model, getGameModelId: () => model.modelId }));
vi.mock("@/libs/daytona/utils", () => ({
  GAME_DIR: "/game",
  PREVIEW_PORT: 3000,
  createGameSandbox: vi.fn(),
  getGameSandbox: async () => ({
    sandbox: {
      fs: {
        getFileDetails: () => ({ isDir: false, size: Buffer.byteLength(html) }),
        downloadFile: async () => {
          const snapshot = Buffer.from(html);
          await setImmediate();
          return snapshot;
        },
        uploadFile: (file: Buffer) => {
          html = file.toString("utf8");
        },
      },
    },
  }),
}));

it("keeps both edits to the preview when the model emits them in one step", async () => {
  html = '<title>Welcome</title>\n<script src="welcome.js"></script>';
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  let firstStep = true;
  model = new MockLanguageModelV4({
    doStream: async () => {
      const edits = firstStep
        ? [
            { toolCallId: "title", find: "Welcome", replace: "Lantern Orbit" },
            { toolCallId: "entry", find: "welcome.js", replace: "game.js" },
          ]
        : [];
      firstStep = false;
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            ...edits.map(({ toolCallId, find, replace }) => ({
              type: "tool-call" as const,
              toolName: "replace_text",
              toolCallId,
              input: JSON.stringify({ path: "index.html", find, replace }),
            })),
            {
              type: "finish" as const,
              finishReason: { unified: edits.length ? "tool-calls" : "stop", raw: undefined },
              usage,
            },
          ],
        }),
      };
    },
  });

  const chat = mockChatAgent(gameChat);
  try {
    const turn = await chat.sendMessage({
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "Build Lantern Orbit" }],
    });
    expect(turn.chunks.filter(({ type }) => type === "tool-output-available")).toHaveLength(2);
    expect(html).toBe('<title>Lantern Orbit</title>\n<script src="game.js"></script>');
  } finally {
    await chat.close();
  }
});
