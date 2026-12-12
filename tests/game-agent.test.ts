import { setImmediate } from "node:timers/promises";

import { mockChatAgent } from "@trigger.dev/sdk/ai/test";
import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";

import { getGameSandbox } from "@/libs/daytona/utils";
import { loadGameMessages, saveGameMessages, saveGameTurn } from "@/libs/games/chat-store";
import { gameChat } from "@/trigger/chat";

const { provisionSandbox, executeCommand } = vi.hoisted(() => ({
  provisionSandbox: vi.fn(),
  executeCommand: vi.fn(async () => ({ exitCode: 0, result: '{"status":"ok"}' })),
}));
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
let html: string;
let model: MockLanguageModelV4;

vi.mock("@/libs/billing/ledger", () => ({ chargeStep: vi.fn(), hasCreditsToBuild: vi.fn() }));
vi.mock("@/libs/billing/pricing", () => ({ getModelRates: () => undefined, priceStep: vi.fn() }));
vi.mock("@/libs/games/chat-store", () => ({
  loadGameMessages: vi.fn(async () => []),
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
      process: { executeCommand },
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

beforeEach(() => vi.clearAllMocks());

it("replies to a greeting without opening a Daytona sandbox", async () => {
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

it.each([
  { optionId: "walk", label: "Walk" },
  { optionId: "", label: "按住空白鍵滑翔，鬆開後降落" },
])("keeps the planning answer and attachment across turns ($label)", async (answer) => {
  const input = {
    dimension: "controls",
    question: "How should the player move?",
    options: [
      { id: "walk", label: "Walk", description: "Follow the paths on the ground." },
      { id: "jump", label: "Jump", description: "Hop between platforms." },
    ],
  };
  let firstTurn = true;
  model = new MockLanguageModelV4({
    doStream: async () => {
      const chunks = firstTurn
        ? [{ type: "tool-call" as const, toolName: "ask_player", toolCallId: "controls", input: JSON.stringify(input) }]
        : [];
      firstTurn = false;
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            ...chunks,
            { type: "finish", finishReason: { unified: chunks.length ? "tool-calls" : "stop", raw: undefined }, usage },
          ],
        }),
      };
    },
  });

  const chat = mockChatAgent(gameChat);
  const metadata = { gameboxMode: "plan", gameboxAsset: "assets/hero.glb" };
  let transcript: UIMessage[] = [];
  vi.mocked(loadGameMessages).mockImplementation(async () => structuredClone(transcript));
  vi.mocked(saveGameTurn).mockImplementation(async ({ messages }) => {
    transcript = messages;
  });
  try {
    const turn = await chat.sendMessage({
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "Plan a game with my hero" }],
      metadata,
    });
    expect(turn.chunks).toContainEqual(
      expect.objectContaining({ type: "tool-input-available", toolCallId: "controls" }),
    );
    const stored = vi.mocked(saveGameMessages).mock.lastCall?.[0].messages;
    expect(stored?.[0].metadata).toEqual(metadata);
    const question = transcript.at(-1);
    expect(question?.role).toBe("assistant");
    if (!question) throw new Error("The agent did not ask a question");
    await chat.sendMessage({
      ...question,
      parts: [
        {
          type: "tool-ask_player",
          state: "output-available",
          toolCallId: "controls",
          input,
          output: answer,
        },
      ],
    });
    expect(vi.mocked(saveGameMessages).mock.lastCall?.[0].messages.at(-1)?.parts).toContainEqual(
      expect.objectContaining({ type: "tool-ask_player", toolCallId: "controls", output: answer }),
    );
    expect(model.doStreamCalls.at(-1)?.prompt).toContainEqual(
      expect.objectContaining({
        role: "tool",
        content: expect.arrayContaining([
          expect.objectContaining({ toolName: "ask_player", output: { type: "json", value: answer } }),
        ]),
      }),
    );
    await chat.sendMessage({
      id: "u2",
      role: "user",
      parts: [{ type: "text", text: "What do you think?" }],
      metadata: { gameboxMode: "chat" },
    });
    await chat.sendMessage({
      id: "u3",
      role: "user",
      parts: [{ type: "text", text: "Build it" }],
      metadata: { gameboxMode: "build" },
    });

    expect(model.doStreamCalls.map(({ tools }) => tools?.map((tool) => tool.name) ?? [])).toEqual([
      ["ask_player"],
      ["ask_player"],
      [],
      expect.arrayContaining(["write_file", "create_blender_asset", "inspect_blender_asset", "optimize_blender_asset"]),
    ]);
    expect(model.doStreamCalls.at(-1)?.tools?.find(({ name }) => name === "create_blender_asset")).toMatchObject({
      inputSchema: {
        properties: {
          parts: {
            items: {
              properties: {
                size: { items: { type: "number" }, minItems: 3, maxItems: 3 },
                position: { items: { type: "number" }, minItems: 3, maxItems: 3 },
              },
            },
          },
        },
      },
    });
    for (const call of model.doStreamCalls) {
      expect(call.prompt).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "system", content: expect.stringContaining("assets/hero.glb") }),
        ]),
      );
    }
    expect(getGameSandbox).not.toHaveBeenCalled();
  } finally {
    await chat.close();
    vi.mocked(loadGameMessages).mockResolvedValue([]);
    vi.mocked(saveGameTurn).mockReset();
  }
});

it("keeps both edits to the preview when the model emits them in one step", async () => {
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
    expect(executeCommand).toHaveBeenCalledTimes(2);
    expect(executeCommand).toHaveBeenNthCalledWith(1, expect.stringContaining("claim-write"), undefined, undefined, 40);
    expect(executeCommand).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("release-write"),
      undefined,
      undefined,
      40,
    );
  } finally {
    await chat.close();
  }
});
