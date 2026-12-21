import { setImmediate } from "node:timers/promises";

import { DaytonaNotFoundError } from "@daytona/sdk/v0";
import { mockChatAgent } from "@trigger.dev/sdk/ai/test";
import { convertToModelMessages, simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";

import { getGameSandbox } from "@/libs/daytona/utils";
import { displayChatMessages, gamePreviewRevision } from "@/libs/games/chat-delivery";
import { loadGameMessages, saveGameMessages, saveGameTurn } from "@/libs/games/chat-store";
import { compactFileReads, createGameTools } from "@/libs/games/tools";
import { gameChat } from "@/trigger/chat";

const { provisionSandbox, executeCommand } = vi.hoisted(() => ({
  provisionSandbox: vi.fn(),
  executeCommand: vi.fn(async () => ({ exitCode: 0, result: '{"status":"ok"}' })),
}));
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
let html: string | undefined;
let statError: Error | undefined;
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
        getFileDetails: (path: string) => {
          if (statError) throw statError;
          if (!path.endsWith("index.html") || html === undefined) throw new DaytonaNotFoundError("File not found");
          return { isDir: false, size: Buffer.byteLength(html) };
        },
        deleteFile: () => {
          html = undefined;
        },
        downloadFile: async () => {
          const snapshot = Buffer.from(html ?? "");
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

beforeEach(() => {
  vi.clearAllMocks();
  statError = undefined;
});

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

it("persists an output-limited turn even when the model produced no reply text", async () => {
  model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [{ type: "finish", finishReason: { unified: "length", raw: "length" }, usage }],
      }),
    }),
  });
  const chat = mockChatAgent(gameChat);
  try {
    const turn = await chat.sendMessage({
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "Build the first level" }],
    });
    expect(turn.chunks).toContainEqual(expect.objectContaining({ type: "finish", finishReason: "length" }));
    expect(vi.mocked(saveGameTurn).mock.lastCall?.[0].messages.at(-1)?.metadata).toMatchObject({
      gameboxTurnOutcome: "turnLimited",
    });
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

it("keeps refused and unchanged file operations separate from real edits", async () => {
  html = "Welcome";
  const tools = createGameTools("fixture", () => {});
  const path = "index.html";
  const options = { toolCallId: "fixture", messages: [], context: {} };

  for (const [find, reason] of [
    ["Missing", "missingText"],
    ["e", "ambiguousText"],
    ["", "emptySearch"],
  ]) {
    expect(await tools.replace_text.execute!({ path, find, replace: "new" }, options)).toMatchObject({
      status: "not_modified",
      reason,
    });
    expect(html).toBe("Welcome");
  }
  expect(await tools.write_file.execute!({ path, content: html }, options)).toMatchObject({ status: "unchanged" });
  expect(await tools.replace_text.execute!({ path, find: "Welcome", replace: "Welcome" }, options)).toMatchObject({
    status: "unchanged",
  });
  expect(await tools.write_file.execute!({ path: "../outside", content: "x" }, options)).toMatchObject({
    status: "not_modified",
    reason: "invalidPath",
  });
  expect(await tools.write_file.execute!({ path, content: "x".repeat(128_001) }, options)).toMatchObject({
    status: "not_modified",
    reason: "tooLarge",
  });
  expect(await tools.delete_file.execute!({ path: "missing.js" }, options)).toMatchObject({
    status: "not_modified",
    reason: "missingFile",
  });
  expect(
    await tools.replace_text.execute!({ path, find: "e", replace: "E", replace_all: true }, options),
  ).toMatchObject({
    status: "changed",
    path,
  });
  expect(html).toBe("WElcomE");
  expect(await tools.delete_file.execute!({ path }, options)).toMatchObject({ status: "changed", path });
  expect(html).toBeUndefined();

  statError = new Error("sandbox offline");
  await expect(tools.write_file.execute!({ path, content: "x" }, options)).rejects.toThrow("sandbox offline");
});

it.each([
  ["Missing", "not_modified", undefined],
  ["e", "not_modified", undefined],
  ["Welcome", "changed", "edit"],
])("reports the same live and recovered result when replacing %s", async (find, status, revision) => {
  html = "Welcome";
  let first = true;
  model = new MockLanguageModelV4({
    doStream: async () => {
      const chunks = first
        ? [
            {
              type: "tool-call" as const,
              toolName: "replace_text",
              toolCallId: "edit",
              input: JSON.stringify({ path: "index.html", find, replace: "New title" }),
            },
          ]
        : [];
      first = false;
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
  try {
    const turn = await chat.sendMessage({
      id: "prompt",
      role: "user",
      parts: [{ type: "text", text: "Edit the title" }],
    });
    expect(turn.chunks).toContainEqual(
      expect.objectContaining({
        type: "tool-output-available",
        toolCallId: "edit",
        output: expect.objectContaining({ status }),
      }),
    );
    const saved = vi.mocked(saveGameTurn).mock.lastCall?.[0].messages ?? [];
    expect(gamePreviewRevision(saved)).toBe(revision);
    const summary = displayChatMessages(saved);
    expect(gamePreviewRevision(summary)).toBe(revision);
    expect(JSON.stringify(summary)).not.toContain("New title");
    expect(html).toBe(revision ? "New title" : "Welcome");
  } finally {
    await chat.close();
  }
});

it("replaces an obsolete read in model input and keeps the stored transcript", async () => {
  html = "<title>First</title>" + "<!-- previous-scene -->".repeat(400);
  const original = html;
  let transcript: UIMessage[] = [];
  vi.mocked(loadGameMessages).mockImplementation(async () => structuredClone(transcript));
  vi.mocked(saveGameTurn).mockImplementation(async ({ messages }) => {
    transcript = messages;
  });

  const editSteps = [
    [
      { name: "read_file", id: "read-old", input: { path: "index.html" } },
      { name: "replace_text", id: "update-old", input: { path: "./index.html", find: "First", replace: "Second" } },
    ],
    [],
    [],
    [
      { name: "read_file", id: "read-current", input: { path: "index.html" } },
      { name: "replace_text", id: "update-current", input: { path: "index.html", find: "Second", replace: "Third" } },
    ],
    [],
  ];
  model = new MockLanguageModelV4({
    doStream: async () => {
      const actions = editSteps.shift() ?? [];
      const chunks = actions.length
        ? actions.map(({ name, id, input }) => ({
            type: "tool-call" as const,
            toolName: name,
            toolCallId: id,
            input: JSON.stringify(input),
          }))
        : [
            { type: "text-start" as const, id: "reply" },
            { type: "text-delta" as const, id: "reply", delta: "Done" },
            { type: "text-end" as const, id: "reply" },
          ];
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            ...chunks,
            {
              type: "finish",
              finishReason: { unified: actions.length ? "tool-calls" : "stop", raw: undefined },
              usage,
            },
          ],
        }),
      };
    },
  });

  const chat = mockChatAgent(gameChat);
  try {
    await chat.sendMessage({
      id: "turn1",
      role: "user",
      metadata: { gameboxMode: "build" },
      parts: [{ type: "text", text: "Rename the title" }],
    });
    expect(html).toContain("<title>Second</title>");
    expect(JSON.stringify(model.doStreamCalls.at(-1)?.prompt)).toContain(original);
    const callsBeforeAsk = model.doStreamCalls.length;
    await chat.sendMessage({
      id: "turn2",
      role: "user",
      metadata: { gameboxMode: "chat" },
      parts: [{ type: "text", text: "What is a cube?" }],
    });
    const last = model.doStreamCalls.at(-1);
    const prompt = JSON.stringify(last?.prompt);
    expect(last?.tools ?? []).toHaveLength(0);
    expect(prompt).toContain("What is a cube?");
    expect(prompt).toContain("read-old");
    expect(prompt).toContain("Use read_file for current contents.");
    expect(prompt).not.toContain("previous-scene");
    expect(JSON.stringify(transcript)).toContain(original);
    expect(JSON.stringify(displayChatMessages(transcript))).not.toContain("previous-scene");
    if (process.env.GAMEBOX_MEASURE_RECOVERY) {
      process.stdout.write(
        JSON.stringify({
          oldFileBytes: Buffer.byteLength(original),
          turn2PromptBytes: Buffer.byteLength(prompt),
          turn2ModelCalls: model.doStreamCalls.length - callsBeforeAsk,
          sandboxLookups: vi.mocked(getGameSandbox).mock.calls.length,
          turn2Tools: last?.tools?.length ?? 0,
        }) + "\n",
      );
    }

    await chat.sendMessage({
      id: "turn3",
      role: "user",
      metadata: { gameboxMode: "build" },
      parts: [{ type: "text", text: "Rename it again" }],
    });
    expect(JSON.stringify(model.doStreamCalls.at(-2)?.prompt)).not.toContain("previous-scene");
    expect(JSON.stringify(model.doStreamCalls.at(-1)?.prompt)).toContain(original.replace("First", "Second"));
    expect(html).toContain("<title>Third</title>");
    expect(vi.mocked(getGameSandbox)).toHaveBeenCalledTimes(2);
  } finally {
    await chat.close();
    vi.mocked(loadGameMessages).mockResolvedValue([]);
    vi.mocked(saveGameTurn).mockReset();
  }
});

it("keeps usable reads and pairs only the exact file result superseded by a deletion", async () => {
  const before: UIMessage = {
    id: "tools",
    role: "assistant",
    parts: [
      {
        type: "tool-read_file",
        toolCallId: "removed",
        state: "output-available",
        input: { path: "index.html" },
        output: "removed body",
      },
      {
        type: "tool-read_file",
        toolCallId: "other",
        state: "output-available",
        input: { path: "assets/index.html" },
        output: "other body",
      },
      {
        type: "tool-replace_text",
        toolCallId: "unsuccessful",
        state: "output-available",
        input: { path: "assets/index.html", find: "x", replace: "y" },
        output: { status: "not_modified" },
      },
      {
        type: "tool-delete_file",
        toolCallId: "delete",
        state: "output-available",
        input: { path: "index.html" },
        output: { status: "changed", path: "index.html" },
      },
      {
        type: "tool-read_file",
        toolCallId: "fresh",
        state: "output-available",
        input: { path: "index.html" },
        output: "No file at index.html.",
      },
    ],
  };
  const history = [before];
  const sent = JSON.stringify(compactFileReads(await convertToModelMessages(history), history));
  expect(sent).not.toContain("removed body");
  expect(sent).toContain("other body");
  expect(sent).toContain("No file at index.html.");
  expect(sent.match(/"toolCallId":"removed"/g)).toHaveLength(2);
  expect(JSON.stringify(history)).toContain("removed body");
});

it.skipIf(!process.env.GAMEBOX_BROWSER_QA)(
  "repairs the browser score with a mock model and the real file tools",
  async () => {
    const { createHash } = await import("node:crypto");
    const { resolve } = await import("node:path");
    const { chromium } = await import("@playwright/test");
    const { gameId } = await import("../e2e/fixtures/data");
    const { mountWorkspace, sandboxOrigin, workspaceOrigin } = await import("../e2e/workspace-fixture");
    html = `<script src="/report.js"></script>
    <button>Pick up</button><button>Restart</button><output>0</output>
    <script>
      window.gameboxRendered = true;
      const [pick, restart] = document.querySelectorAll("button");
      const score = document.querySelector("output");
      let points = 0;
      pick.onclick = () => score.value = points += 0;
      restart.onclick = () => score.value = points = 0;
    </script>`;
    const fileRevision = () =>
      createHash("sha256")
        .update(html ?? "")
        .digest("hex");
    const initialRevision = fileRevision();
    let editing = true;
    model = new MockLanguageModelV4({
      doStream: async ({ prompt }) => {
        const chunks = editing
          ? [
              {
                type: "tool-call" as const,
                toolName: "read_file",
                toolCallId: "read-score",
                input: '{"path":"index.html"}',
              },
              {
                type: "tool-call" as const,
                toolName: "replace_text",
                toolCallId: "fix-score",
                input: '{"path":"index.html","find":"points += 0","replace":"points += 1"}',
              },
            ]
          : [
              { type: "text-start" as const, id: "try" },
              {
                type: "text-delta" as const,
                id: "try",
                delta: "Try picking up one pinecone. The score should reach 1.",
              },
              { type: "text-end" as const, id: "try" },
            ];
        if (editing) {
          expect(JSON.stringify(prompt)).toContain(initialRevision);
          expect(JSON.stringify(prompt)).toContain("I expected 1 after picking up a pinecone.");
        }
        const finishReason = editing ? "tool-calls" : "stop";
        editing = false;
        return {
          stream: simulateReadableStream({
            initialDelayInMs: null,
            chunkDelayInMs: null,
            chunks: [...chunks, { type: "finish", finishReason: { unified: finishReason, raw: undefined }, usage }],
          }),
        };
      },
    });

    const chat = mockChatAgent(gameChat);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
      const initialMessages: UIMessage[] = [
        {
          id: "prior-edit",
          role: "assistant",
          parts: [
            {
              type: "tool-write_file",
              state: "output-available",
              toolCallId: "prior-write",
              input: { path: "index.html" },
              output: { status: "changed" },
            },
          ],
        },
      ];
      const requests = await mountWorkspace(page, { messages: initialMessages, hasPreview: true }, (route, url) => {
        if (url.pathname.endsWith("/preview")) {
          return route.fulfill({
            json: {
              url: sandboxOrigin + "/score",
              versions: {
                revision: fileRevision(),
                canRestore: false,
                canPublish: false,
                shareId: null,
                checkpointable: false,
              },
            },
          });
        }
        if (url.origin === sandboxOrigin && url.pathname === "/report.js") {
          return route.fulfill({ path: resolve("src/libs/games/runtime/report.js"), contentType: "text/javascript" });
        }
        if (url.origin === sandboxOrigin && url.pathname === "/score") {
          return route.fulfill({ contentType: "text/html", body: html });
        }
        if (url.pathname.startsWith("/fixture/turns/")) {
          return chat
            .sendMessage(route.request().postDataJSON())
            .then(({ chunks }) => route.fulfill({ json: { chunks } }));
        }
      });
      await page.goto(`${workspaceOrigin}/games/${gameId}`);
      const game = page.frameLocator("iframe");
      await game.getByRole("button", { name: "Pick up" }).click();
      expect(await game.locator("output").textContent()).toBe("0");
      await page.getByRole("button", { name: "Report a problem" }).click();
      const draft = page.locator("textarea[name=prompt]");
      const value = await draft.inputValue();
      expect(value).toContain(initialRevision);
      await draft.fill(value + " I expected 1 after picking up a pinecone.");
      expect(requests.filter(({ method }) => method === "POST")).toHaveLength(0);
      await page.getByRole("button", { name: "Send message" }).click();
      await page.getByRole("button", { name: "Play this version" }).click();
      expect(html).toContain("points += 1");
      expect(fileRevision()).not.toBe(initialRevision);
      await game.getByRole("button", { name: "Pick up" }).click();
      expect(await game.locator("output").textContent()).toBe("1");
      await game.getByRole("button", { name: "Restart" }).click();
      expect(await game.locator("output").textContent()).toBe("0");
      expect(requests.filter(({ path }) => path.startsWith("/fixture/turns/"))).toHaveLength(1);
    } finally {
      await browser.close();
      await chat.close();
    }
  },
  20_000,
);
