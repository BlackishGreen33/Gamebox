import { NotFoundError } from "@trigger.dev/sdk";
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

const { getGame, retrieveRun, retrieveSession } = vi.hoisted(() => ({
  getGame: vi.fn(),
  retrieveRun: vi.fn(),
  retrieveSession: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/libs/games/queries", () => ({ getGame }));
vi.mock("@trigger.dev/sdk", () => ({
  NotFoundError: class extends Error {},
  sessions: { retrieve: retrieveSession },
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
  retrieveSession.mockReset();
  retrieveSession.mockResolvedValue({ currentRunId: "run" });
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

it("reads both channels together on the first turn", async () => {
  saveGame([prompt]);
  const output = Promise.withResolvers<Response>();
  const fetchRecords = channels([submission(0, prompt)]);
  fetchRecords.mockImplementationOnce(() => output.promise);

  const snapshot = restore("message-prompt");
  try {
    await vi.waitFor(() => expect(fetchRecords).toHaveBeenCalledTimes(2));
  } finally {
    output.resolve(Response.json({ records: [] }));
  }
  await expect(snapshot).resolves.toMatchObject({ phase: "queued", received: true });
});

it("uses the saved input checkpoint while the session lookup is pending", async () => {
  saveGame([prompt, question], "4");
  const session = Promise.withResolvers<{ currentRunId: string }>();
  retrieveSession.mockReturnValueOnce(session.promise);
  const fetchRecords = channels([submission(0, prompt)], [boundary(4, 0, 0)]);

  const snapshot = restore();
  try {
    await vi.waitFor(() => expect(fetchRecords).toHaveBeenCalledTimes(2));
    expect(fetchRecords.mock.calls[1][0].searchParams.get("afterEventId")).toBe("0");
  } finally {
    session.resolve({ currentRunId: "run" });
  }
  await expect(snapshot).resolves.toMatchObject({ phase: "idle", session: { isStreaming: false } });
});

it.each(["missing", "closed"])("aborts a channel read when the session is %s", async (status) => {
  saveGame([prompt, question], "4");
  if (status === "closed") retrieveSession.mockResolvedValue({ closedAt: new Date() });
  else retrieveSession.mockRejectedValue(new NotFoundError(404, undefined, "Not found", undefined));
  const fetchRecords = channels([]);
  fetchRecords.mockImplementationOnce(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  );

  await expect(restore()).resolves.toMatchObject({ phase: status === "closed" ? "sessionClosed" : "idle" });
  expect(fetchRecords).toHaveBeenCalledTimes(1);
  expect(fetchRecords.mock.calls[0][1]?.signal?.aborted).toBe(true);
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
        output: "Wrote index.html (1 lines).",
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
    { toolCallId: "read", input: { path: "index.html" }, output: { status: "read" } },
    { toolCallId: "edit", input: { path: "index.html" }, output: { status: "changed" } },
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

it("uses only confirmed legacy file edits to advance the preview", () => {
  const legacy: UIMessage = {
    role: "assistant",
    id: "legacy",
    parts: [
      {
        type: "tool-list_files",
        toolCallId: "list",
        state: "output-available",
        input: null,
        output: "index.html (24 bytes)",
      },
      {
        type: "tool-replace_text",
        toolCallId: "edited",
        state: "output-available",
        input: { path: "index.html" },
        output: "Replaced 1 occurrence in index.html.",
      },
      {
        type: "tool-replace_text",
        toolCallId: "refused",
        state: "output-available",
        input: { path: "index.html" },
        output: "That text isn't in index.html. Read the file.",
      },
      {
        type: "tool-delete_file",
        toolCallId: "unknown",
        state: "output-available",
        input: { path: "old.html" },
        output: null,
      },
    ],
  };
  const summary = displayChatMessages([legacy]);
  expect(gamePreviewRevision([legacy])).toBe("edited");
  expect(gamePreviewRevision(summary)).toBe("edited");
  expect(summary[0].parts.slice(1)).toMatchObject([
    { output: { status: "changed" } },
    { output: { status: "not_modified", reason: "missingText" } },
    { output: { status: "unknown" } },
  ]);
});

it("starts both channel reads for a short settled chat only after authorizing the game", async () => {
  const snapshot = recordChatOutcome(
    [prompt, { id: "a1", role: "assistant", parts: [{ type: "text", text: "Ready." }] }],
    "idle",
  );
  const authorized = Promise.withResolvers<unknown>();
  getGame.mockReturnValue(authorized.promise);
  const records = channels([submission(0, prompt)], [boundary(5, 0, 0)]);
  const output = Promise.withResolvers<Response>();
  records.mockImplementationOnce(() => output.promise);
  const restoring = restore();
  expect(retrieveSession).not.toHaveBeenCalled();
  expect(records).not.toHaveBeenCalled();
  authorized.resolve({ messages: snapshot, chatLastEventId: "5", chatAccessToken: "test" });

  await vi.waitFor(() => expect(records).toHaveBeenCalledTimes(2));
  output.resolve(Response.json({ records: [boundary(5, 0, 0)] }));
  await expect(restoring).resolves.toMatchObject({ phase: "idle", messages: snapshot });
});

it("checks again when output shows a newer input than the parallel read observed", async () => {
  const prior = { id: "reply", role: "assistant", parts: [{ type: "text", text: "Ready." }] } satisfies UIMessage;
  const next = { ...prompt, id: "next" };
  saveGame(recordChatOutcome([prompt, prior], "idle"), "5");
  const records = channels([submission(0, prompt), submission(2, next)], [boundary(5, 0, 0), boundary(9, 2, 2)]);
  records.mockImplementationOnce(async () => Response.json({ records: [boundary(5, 0, 0), boundary(9, 2, 2)] }));
  records.mockImplementationOnce(async () => Response.json({ records: [submission(0, prompt)] }));
  await expect(restore()).resolves.toMatchObject({
    phase: "queued",
    session: { activeInputSeq: 2, isStreaming: true },
  });
  expect(records).toHaveBeenCalledTimes(3);
  expect(records.mock.calls[2][0].searchParams.get("afterEventId")).toBe("0");
});

it("does not look up Trigger data for a game outside the active organization", async () => {
  getGame.mockResolvedValue(undefined);
  const records = channels([]);
  await expect(restore()).resolves.toBeUndefined();
  expect(records).not.toHaveBeenCalled();
  expect(retrieveSession).not.toHaveBeenCalled();
});
