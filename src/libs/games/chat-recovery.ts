import "server-only";

import { NotFoundError, runs, sessions } from "@trigger.dev/sdk";
import type { ChatSessionPersistedState } from "@trigger.dev/sdk/chat";
import { z } from "zod";

import { games } from "@/libs/db/schema";
import {
  applyChatInput,
  chatDeliveryId,
  displayChatMessages,
  hasChatDelivery,
  pendingChatDeliveryId,
  readChatInput,
  savedChatOutcome,
} from "@/libs/games/chat-delivery";
import { createSessionToken } from "@/libs/games/chat-session";
import { getGame } from "@/libs/games/queries";

const channelRecords = z.object({
  records: z.array(
    z.object({
      seqNum: z.int().nonnegative(),
      data: z.unknown(),
      headers: z.array(z.tuple([z.string(), z.string()])).default([]),
    }),
  ),
});

const cursor = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative());

function readCursor(headers: [string, string][], key: string) {
  return cursor.safeParse(headers.find(([name]) => name === key)?.[1]).data;
}

async function readChannel(chatId: string, direction: "in" | "out", signal: AbortSignal, after?: string) {
  const url = new URL(
    `/realtime/v1/sessions/${encodeURIComponent(chatId)}/${direction}/records`,
    process.env.TRIGGER_API_URL ?? "https://api.trigger.dev",
  );
  if (after !== undefined) url.searchParams.set("afterEventId", after);

  const { TRIGGER_PREVIEW_BRANCH, VERCEL_GIT_COMMIT_REF, TRIGGER_DEV_BRANCH } = process.env;
  // Keep raw channel reads on the same branch as the Trigger SDK session calls.
  const branch =
    TRIGGER_PREVIEW_BRANCH ??
    VERCEL_GIT_COMMIT_REF ??
    (TRIGGER_DEV_BRANCH === "default" ? undefined : TRIGGER_DEV_BRANCH);
  const response = await fetch(url, {
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${process.env.TRIGGER_SECRET_KEY}`,
      ...(branch && { "x-trigger-branch": branch }),
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error(`Could not read the chat channel (${response.status})`);

  return channelRecords.parse(await response.json()).records;
}

async function readRecoveryRecords(chatId: string, savedCursor: number, signal: AbortSignal, readInputEarly = false) {
  const [output, initialInput] = await Promise.all([
    readChannel(chatId, "out", signal, savedCursor > 0 ? String(savedCursor - 1) : undefined),
    savedCursor < 0
      ? readChannel(chatId, "in", signal)
      : readInputEarly
        ? readChannel(chatId, "in", signal).catch(() => undefined)
        : undefined,
  ]);
  const completedTurns = output
    .filter(({ headers }) => headers.some(([name, value]) => name === "trigger-control" && value === "turn-complete"))
    .map(({ seqNum, headers }) => ({
      seqNum,
      resumeFrom: readCursor(headers, "session-in-event-id"),
      observedThrough: readCursor(headers, "session-in-consumed-id"),
    }));
  const savedInputFloor = completedTurns.find(({ seqNum }) => seqNum === savedCursor)?.resumeFrom;
  const latestInput = initialInput?.at(-1)?.seqNum ?? -1;
  const laterBoundary =
    readInputEarly &&
    completedTurns.some(
      ({ seqNum, resumeFrom, observedThrough }) =>
        seqNum > savedCursor && (observedThrough ?? resumeFrom ?? -1) > latestInput,
    );
  const input =
    initialInput && !laterBoundary
      ? initialInput.filter(({ seqNum }) => savedInputFloor === undefined || seqNum > savedInputFloor)
      : await readChannel(chatId, "in", signal, savedInputFloor?.toString());
  return { completedTurns, savedInputFloor, input };
}

export async function restoreGameChat({
  chatId,
  pendingDelivery,
  signal,
}: {
  chatId: string;
  pendingDelivery?: string;
  signal: AbortSignal;
}) {
  const game = await getGame(chatId, {
    messages: games.messages,
    chatAccessToken: games.chatAccessToken,
    chatLastEventId: games.chatLastEventId,
    sandboxId: games.sandboxId,
  });
  if (!game) return;
  signal.throwIfAborted();

  const messages = game.messages;
  const hasPreview = Boolean(game.sandboxId);
  const outcome = savedChatOutcome(messages);
  const openingPrompt =
    !outcome && messages.length === 1 && messages[0].role === "user" && game.chatLastEventId === null;
  const persistedDelivery = !openingPrompt && hasChatDelivery(messages, pendingDelivery);
  const settledPhase = outcome ?? (messages.at(-1)?.role === "user" ? "turnFailed" : "idle");
  const savedCursor = cursor.safeParse(game.chatLastEventId).data ?? -1;
  // Start both channel reads as early as their cursors allow. A missing or
  // closed session still takes precedence over an error reading its records.
  const earlyRead = new AbortController();
  // ponytail: short settled chats can read the full input tail in parallel.
  // Keep the cursor-bounded read for longer histories and delivery recovery.
  const readInputEarly = outcome === "idle" && !pendingDelivery && messages.length <= 8;
  const records =
    savedCursor >= 0
      ? readRecoveryRecords(chatId, savedCursor, AbortSignal.any([signal, earlyRead.signal]), readInputEarly).then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        )
      : undefined;
  const session = await sessions.retrieve(chatId, { retry: { maxAttempts: 1 } }).catch((error: unknown) => {
    earlyRead.abort();
    signal.throwIfAborted();
    if (!(error instanceof NotFoundError)) throw error;
  });
  signal.throwIfAborted();
  if (!session || session.closedAt) {
    earlyRead.abort();
    return {
      messages: displayChatMessages(messages),
      hasPreview,
      phase: session ? "sessionClosed" : openingPrompt ? "start" : settledPhase,
      received: persistedDelivery,
    } as const;
  }

  const recordsResult = await records;
  if (recordsResult && "error" in recordsResult) throw recordsResult.error;
  const { completedTurns, savedInputFloor, input } =
    recordsResult?.value ?? (await readRecoveryRecords(chatId, savedCursor, signal));
  signal.throwIfAborted();
  const submissions = input.flatMap(({ data, seqNum }) => {
    const message = readChatInput(data);
    const id = message && chatDeliveryId(message);
    return message && id ? [{ message, seqNum, id }] : [];
  });
  const received = persistedDelivery || submissions.some(({ id }) => id === pendingDelivery);

  // If the checkpoint was trimmed, the tail may still represent an input
  // saved by onTurnStart. Older persisted inputs have already been rendered.
  const pending = outcome ? undefined : pendingChatDeliveryId(messages);
  const next = submissions.find(
    ({ id }) => openingPrompt || savedInputFloor !== undefined || id === pending || !hasChatDelivery(messages, id),
  );
  if (openingPrompt && !next) {
    return { messages: displayChatMessages(messages), hasPreview, phase: "start", received } as const;
  }

  const sessionState: ChatSessionPersistedState = {
    publicAccessToken: game.chatAccessToken || (await createSessionToken(chatId)),
    lastEventId: game.chatLastEventId ?? undefined,
    isStreaming: false,
  };
  if (!next) {
    return {
      messages: displayChatMessages(messages),
      hasPreview,
      phase: settledPhase,
      session: sessionState,
      received,
    } as const;
  }

  const thread = displayChatMessages(applyChatInput(messages, next.message));
  // A stale boundary can lack a resume cursor. Its observed input high water
  // still tells us whether it was written before our input reached the worker.
  const earlierBoundary = completedTurns.findLast(
    ({ observedThrough, resumeFrom }) => (observedThrough ?? resumeFrom ?? Infinity) < next.seqNum,
  );
  const replayAfter = Math.max(savedCursor, earlierBoundary?.seqNum ?? -1);
  const completed = completedTurns.some(
    ({ seqNum, resumeFrom }) => seqNum > replayAfter && resumeFrom !== undefined && resumeFrom >= next.seqNum,
  );
  const run =
    !completed && session.currentRunId
      ? await runs.retrieve(session.currentRunId, { retry: { maxAttempts: 1 } })
      : undefined;

  if (!completed && (!run || run.isCompleted || run.status === "CANCELED" || run.status === "EXPIRED")) {
    return {
      messages: thread,
      hasPreview,
      phase: "turnFailed",
      session: sessionState,
      received,
      ...(run && run.status !== "COMPLETED" && { failedInputSeq: next.seqNum }),
    } as const;
  }

  return {
    messages: thread,
    hasPreview,
    phase: run?.status === "PENDING_VERSION" ? "waitingForWorker" : "queued",
    // A worker emits turn-complete before the Neon write. Replay that response
    // until the database checkpoint catches up to the input.
    session: {
      ...sessionState,
      lastEventId: replayAfter >= 0 ? String(replayAfter) : undefined,
      activeInputSeq: next.seqNum,
      isStreaming: true,
    },
    received,
  } as const;
}
