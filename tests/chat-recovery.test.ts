import type { UIMessage } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { restoreGameChat } from "@/libs/games/chat-actions";
import { recordChatOutcome, restoreAssistantParts } from "@/libs/games/chat-delivery";

const { authorizeGame, retrieveRun } = vi.hoisted(() => ({ authorizeGame: vi.fn(), retrieveRun: vi.fn() }));

vi.mock("@/libs/games/authorize", () => ({ authorizeGame }));
vi.mock("@/libs/billing/ledger", () => ({ hasCreditsToBuild: vi.fn(), OUT_OF_CREDITS: "Out of credits" }));
vi.mock("@trigger.dev/sdk/ai", () => ({ chat: { createStartSessionAction: vi.fn() } }));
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

function authorize(messages: UIMessage[], chatLastEventId: string | null = null) {
  authorizeGame.mockResolvedValue({ game: { messages, chatLastEventId, chatAccessToken: "test-token" } });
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

it("reads the chat channels from the configured Trigger branch", async () => {
  vi.stubEnv("TRIGGER_PREVIEW_BRANCH", "gamebox-demo");
  authorize([prompt]);
  const fetchRecords = channels([submission(0, prompt)]);

  await restoreGameChat(gameId, "message-prompt");

  expect(fetchRecords).toHaveBeenCalledTimes(2);
  for (const [, init] of fetchRecords.mock.calls) {
    expect(new Headers(init?.headers).get("x-trigger-branch")).toBe("gamebox-demo");
  }
});

it("only starts an already stored opening prompt when Trigger has not received it", async () => {
  authorize([prompt]);
  channels([]);
  await expect(restoreGameChat(gameId, "message-prompt")).resolves.toEqual({
    messages: [prompt],
    phase: "start",
    received: false,
  });

  channels([submission(0, prompt)]);
  await expect(restoreGameChat(gameId, "message-prompt")).resolves.toMatchObject({
    messages: [prompt],
    phase: "queued",
    received: true,
    session: { activeInputSeq: 0, isStreaming: true },
  });
});

it("restores an accepted answer past an older completion without repeating the question", async () => {
  authorize([prompt, question], "4");
  channels([submission(0, prompt), submission(1, answer)], [boundary(5, undefined, 0)]);

  const snapshot = await restoreGameChat(gameId, "answer-controls");
  expect(snapshot).toMatchObject({
    phase: "queued",
    received: true,
    session: { lastEventId: "5", activeInputSeq: 1, isStreaming: true },
  });
  expect(snapshot.messages).toHaveLength(2);
  expect(snapshot.messages[1].parts[0]).toMatchObject({
    input: question.parts[0].input,
    output: answer.parts[0].output,
  });

  const reply: UIMessage = {
    id: question.id,
    role: "assistant",
    parts: [{ type: "text", text: "The game is ready." }],
  };
  const replay = restoreAssistantParts([prompt, reply], snapshot.messages[1]);
  expect(replay[1].parts).toEqual([...snapshot.messages[1].parts, ...reply.parts]);
  expect(restoreAssistantParts(replay, snapshot.messages[1])).toBe(replay);
});

it("restores the mode and attachment when a follow-up message reached Trigger before Postgres", async () => {
  const finished: UIMessage = { id: "a1", role: "assistant", parts: [{ type: "text", text: "Ready" }] };
  const next: UIMessage = {
    id: "next",
    role: "user",
    parts: [{ type: "text", text: "Use my model" }],
    metadata: { gameboxMode: "build", gameboxAsset: "assets/hero.glb" },
  };
  authorize([prompt, finished], "4");
  channels([submission(0, prompt), submission(1, next)], [boundary(4, 0, 0)]);

  await expect(restoreGameChat(gameId, "message-next")).resolves.toMatchObject({
    phase: "queued",
    received: true,
    messages: [prompt, finished, next],
  });
});

it("replays a finished turn when the output reaches Trigger before the database write", async () => {
  authorize([prompt, question], "4");
  const fetchRecords = channels([submission(0, prompt), submission(1, answer)], [boundary(4, 0, 1), boundary(8, 1, 1)]);

  await expect(restoreGameChat(gameId, "answer-controls")).resolves.toMatchObject({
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
    authorize(messages, "4");
    channels([submission(0, prompt)]);

    await expect(restoreGameChat(gameId)).resolves.toMatchObject({ phase, session: { isStreaming: false } });
    expect(retrieveRun).not.toHaveBeenCalled();

    authorize(messages);
    channels([]);
    await expect(restoreGameChat(gameId)).resolves.toMatchObject({ phase });
  },
);
