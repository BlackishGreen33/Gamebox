import { type UIMessage, validateUIMessages } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  displayChatMessages,
  gamePreviewRevision,
  recordChatOutcome,
  restoreAssistantParts,
} from "@/libs/games/chat-delivery";
import { restoreGameChat } from "@/libs/games/chat-recovery";
import { REFERENCE_CONTEXT_PREFIX } from "@/libs/games/conversation-reference";

const { getGame, retrieveRun } = vi.hoisted(() => ({ getGame: vi.fn(), retrieveRun: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/libs/games/queries", () => ({ getGame }));
vi.mock("@trigger.dev/sdk", () => ({
  sessions: { retrieve: () => Promise.resolve({ currentRunId: "run" }) },
  runs: { retrieve: retrieveRun },
}));

const gameId = "12345678-1234-4321-8234-123456789abc";
const prompt: UIMessage = { id: "prompt", role: "user", parts: [{ type: "text", text: "Build Lantern Walk" }] };
const question = {
  id: "question",
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "ask_player",
      toolCallId: "controls",
      state: "input-available",
      input: {
        question: "How should the player move?",
        options: [
          { id: "walk", label: "Walk" },
          { id: "jump", label: "Jump" },
        ],
      },
    },
  ],
} satisfies UIMessage;
const answer = {
  id: question.id,
  role: question.role,
  parts: [
    {
      type: "dynamic-tool",
      toolName: "ask_player",
      toolCallId: "controls",
      state: "output-available",
      output: { optionId: "walk", label: "Walk" },
    },
  ],
};

function saveGame(messages: UIMessage[], chatLastEventId: string | null = null) {
  getGame.mockResolvedValue({ messages, chatLastEventId, chatAccessToken: "test-token" });
}

function restore(pendingDelivery?: string) {
  return restoreGameChat({ chatId: gameId, pendingDelivery, signal: new AbortController().signal });
}

function submission(seqNum: number, message: UIMessage | typeof answer) {
  return { seqNum, data: JSON.stringify({ kind: "message", payload: { trigger: "submit-message", message } }) };
}

function boundary(seqNum: number, resumeFrom: number | undefined, observedThrough: number) {
  const headers = [
    ["trigger-control", "turn-complete"],
    ["session-in-consumed-id", String(observedThrough)],
  ];
  if (resumeFrom !== undefined) headers.push(["session-in-event-id", String(resumeFrom)]);
  return { seqNum, data: "", headers };
}

function channels(input: ReturnType<typeof submission>[], output: ReturnType<typeof boundary>[] = []) {
  const fetchRecords = vi.fn(async (url: URL, _init?: RequestInit) => {
    const after = Number(url.searchParams.get("afterEventId") ?? -1);
    const records = url.pathname.endsWith("/in/records") ? input : output;
    return Response.json({ records: records.filter(({ seqNum }) => seqNum > after) });
  });
  vi.stubGlobal("fetch", fetchRecords);
  return fetchRecords;
}

beforeEach(() => {
  retrieveRun.mockReset();
  retrieveRun.mockResolvedValue({ status: "EXECUTING", isCompleted: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ["gamebox-demo", "main", "dev", "gamebox-demo"],
  [undefined, "main", "dev", "main"],
  [undefined, undefined, "dev", "dev"],
  [undefined, undefined, "default", null],
])(
  "routes both chat channels with preview=%s, Git=%s, development=%s",
  async (previewBranch, gitBranch, devBranch, expected) => {
    vi.stubEnv("TRIGGER_PREVIEW_BRANCH", previewBranch);
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", gitBranch);
    vi.stubEnv("TRIGGER_DEV_BRANCH", devBranch);
    saveGame([prompt]);
    const fetchRecords = channels([submission(0, prompt)]);

    await restore("message-prompt");

    expect(fetchRecords).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchRecords.mock.calls) {
      expect(new Headers(init?.headers).get("x-trigger-branch")).toBe(expected);
    }
  },
);

it("only starts an already stored opening prompt when Trigger has not received it", async () => {
  saveGame([prompt]);
  channels([]);
  await expect(restore("message-prompt")).resolves.toEqual({
    messages: [prompt],
    hasPreview: false,
    phase: "start",
    received: false,
  });

  channels([submission(0, prompt)]);
  await expect(restore("message-prompt")).resolves.toMatchObject({
    messages: [prompt],
    phase: "queued",
    received: true,
    session: { activeInputSeq: 0, isStreaming: true },
  });
});

it.each([
  ["EXPIRED", false],
  ["CANCELED", false],
  ["CRASHED", true],
])("ends the wait when a run is %s without a completed turn", async (status, isCompleted) => {
  saveGame([prompt]);
  channels([submission(0, prompt)]);
  retrieveRun.mockResolvedValue({ status, isCompleted });

  await expect(restore("message-prompt")).resolves.toMatchObject({
    messages: [prompt],
    phase: "turnFailed",
    received: true,
    failedInputSeq: 0,
    session: { isStreaming: false },
  });
});

it("restores an accepted answer past an older completion without repeating the question", async () => {
  saveGame([prompt, question], "4");
  channels([submission(0, prompt), submission(1, answer)], [boundary(5, undefined, 0)]);

  const snapshot = await restore("answer-controls");
  expect(snapshot).toMatchObject({
    phase: "queued",
    received: true,
    session: { lastEventId: "5", activeInputSeq: 1, isStreaming: true },
  });
  expect(snapshot?.messages).toHaveLength(2);
  expect(snapshot?.messages[1].parts[0]).toMatchObject({
    input: question.parts[0].input,
    output: answer.parts[0].output,
  });

  const reply: UIMessage = {
    id: question.id,
    role: "assistant",
    parts: [{ type: "text", text: "The game is ready." }],
  };
  const restoredQuestion = snapshot?.messages[1];
  const replay = restoreAssistantParts([prompt, reply], restoredQuestion);
  expect(replay[1].parts).toEqual([...(restoredQuestion?.parts ?? []), ...reply.parts]);
  expect(restoreAssistantParts(replay, restoredQuestion)).toBe(replay);
});

it("restores follow-up settings and reference links while hiding the excerpts from the browser", async () => {
  const finished: UIMessage = { id: "a1", role: "assistant", parts: [{ type: "text", text: "Ready" }] };
  const visiblePart = { type: "text", text: "Use my model" } as const;
  const next: UIMessage = {
    id: "next",
    role: "user",
    parts: [visiblePart, { type: "text", text: `${REFERENCE_CONTEXT_PREFIX}Earlier conversation` }],
    metadata: {
      gameboxMode: "build",
      gameboxAsset: "assets/hero.glb",
      gameboxReferences: [{ gameId, messageId: prompt.id }],
    },
  };
  saveGame([prompt, finished], "4");
  channels([submission(0, prompt), submission(1, next)], [boundary(4, 0, 0)]);

  await expect(restore("message-next")).resolves.toMatchObject({
    phase: "queued",
    received: true,
    messages: [prompt, finished, { ...next, parts: [visiblePart] }],
  });
});

it("replays a finished turn when the output reaches Trigger before the database write", async () => {
  saveGame([prompt, question], "4");
  const fetchRecords = channels([submission(0, prompt), submission(1, answer)], [boundary(4, 0, 1), boundary(8, 1, 1)]);

  await expect(restore("answer-controls")).resolves.toMatchObject({
    received: true,
    session: { lastEventId: "4", activeInputSeq: 1, isStreaming: true },
  });
  expect(fetchRecords.mock.calls[1][0].searchParams.get("afterEventId")).toBe("0");
  expect(retrieveRun).not.toHaveBeenCalled();
});

it.each(["stopped", "turnFailed"] as const)(
  "restores a %s turn after reload even if the old cursor was trimmed",
  async (phase) => {
    const messages = recordChatOutcome([prompt], phase);
    saveGame(messages, "4");
    channels([submission(0, prompt)]);

    await expect(restore()).resolves.toMatchObject({ phase, session: { isStreaming: false } });
    expect(retrieveRun).not.toHaveBeenCalled();

    saveGame(messages);
    channels([]);
    await expect(restore()).resolves.toMatchObject({ phase });
  },
);

it("keeps valid tool activity and questions in browser history without file contents", async () => {
  const toolMessage: UIMessage = {
    id: "files",
    role: "assistant",
    parts: [
      { type: "reasoning", text: "Private scratch work" },
      {
        type: "tool-read_file",
        toolCallId: "read",
        state: "output-available",
        input: { path: "index.html" },
        output: "Old file contents",
      },
      {
        type: "tool-write_file",
        toolCallId: "edit",
        state: "output-available",
        input: { path: "index.html", content: "New file contents" },
        output: "Wrote index.html",
      },
      {
        type: "tool-create_blender_asset",
        toolCallId: "model",
        state: "output-available",
        input: { parts: [] },
        output: { status: "ready", path: "assets/model.glb" },
      },
      {
        type: "tool-optimize_blender_asset",
        toolCallId: "failed-model",
        state: "output-available",
        input: { path: "assets/model.glb" },
        output: { status: "failed", message: "Blender could not export the model" },
      },
    ],
  };
  const compact = displayChatMessages([prompt, toolMessage, question]);

  expect(compact[1].parts).toMatchObject([
    { toolCallId: "read", input: { path: "index.html" }, output: null },
    { toolCallId: "edit", input: { path: "index.html" }, output: null },
    { toolCallId: "model", input: null, output: { status: "ready" } },
    { toolCallId: "failed-model", input: { path: "assets/model.glb" }, output: { status: "failed" } },
  ]);
  expect(compact[1].parts[1]).not.toHaveProperty("input.content");
  expect(compact[2]).toEqual(question);
  expect(gamePreviewRevision(compact)).toBe("model");
  expect(gamePreviewRevision([...compact, prompt])).toBe("model");
  expect(gamePreviewRevision([prompt, question])).toBeUndefined();
  await expect(validateUIMessages({ messages: JSON.parse(JSON.stringify(compact)) })).resolves.toHaveLength(3);
});
