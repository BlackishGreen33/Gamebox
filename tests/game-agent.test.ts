import { setImmediate } from "node:timers/promises";

import { mockChatAgent } from "@trigger.dev/sdk/ai/test";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";

import { getGameSandbox } from "@/libs/daytona/utils";
import { gameChat } from "@/trigger/chat";

const { provisionSandbox } = vi.hoisted(() => ({ provisionSandbox: vi.fn() }));
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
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
  createGameSandbox: provisionSandbox,
  getGameSandbox: vi.fn(async () => ({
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
  })),
}));

it("replies to a greeting without opening a Daytona sandbox", async () => {
  vi.clearAllMocks();
  model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: "text-start", id: "reply" },
          { type: "text-delta", id: "reply", delta: "你好！" },
          { type: "text-end", id: "reply" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ],
      }),
    }),
  });

  const chat = mockChatAgent(gameChat);
  try {
    const turn = await chat.sendMessage({ id: "u1", role: "user", parts: [{ type: "text", text: "你好" }] });
    expect(turn.chunks).toContainEqual(expect.objectContaining({ type: "text-delta", delta: "你好！" }));
    expect(provisionSandbox).not.toHaveBeenCalled();
    expect(getGameSandbox).not.toHaveBeenCalled();
  } finally {
    await chat.close();
  }
});

it("keeps both edits to the preview when the model emits them in one step", async () => {
  vi.clearAllMocks();
  html = '<title>Welcome</title>\n<script src="welcome.js"></script>';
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
    expect(getGameSandbox).toHaveBeenCalledExactlyOnceWith(chat.chatId);
    expect(html).toBe('<title>Lantern Orbit</title>\n<script src="game.js"></script>');
  } finally {
    await chat.close();
  }
});
