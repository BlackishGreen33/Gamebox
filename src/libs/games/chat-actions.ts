"use server";

import * as Sentry from "@sentry/nextjs";
import { auth as triggerAuth, NotFoundError, runs, sessions } from "@trigger.dev/sdk";
import { chat, type ChatStartSessionParams } from "@trigger.dev/sdk/ai";
import type { ChatSessionPersistedState } from "@trigger.dev/sdk/chat";
import { z } from "zod";

import { hasCreditsToBuild, OUT_OF_CREDITS } from "@/libs/billing/ledger";
import { authorizeGame } from "@/libs/games/authorize";
import {
  applyChatInput,
  chatDeliveryId,
  hasChatDelivery,
  pendingChatDeliveryId,
  readChatInput,
  savedChatOutcome,
} from "@/libs/games/chat-delivery";
import { describeError, elapsed } from "@/libs/observability";
import type { gameChat } from "@/trigger/chat";

const startSession = chat.createStartSessionAction<typeof gameChat>("game-chat");

/**
 * Creates the chat session and triggers its first run, then returns a
 * session-scoped token. Idempotent on (environment, chatId), so two tabs
 * converge on one session.
 */
export async function startGameChatSession(params: ChatStartSessionParams<typeof gameChat>) {
  const startedAt = performance.now();

  const { orgId } = await authorizeGame(params.chatId, "startGameChatSession");

  // Checked before the session exists rather than inside it: a session that
  // cannot afford a turn should never be created, because creating one starts a
  // run that sits there waiting for a message it will only refuse. The agent
  // checks again on every turn after this — a thread outlives the balance that
  // opened it.
  if (!(await hasCreditsToBuild(orgId))) {
    Sentry.logger.info(Sentry.logger.fmt`Refused a chat session for game ${params.chatId} — no credits`, {
      "game.id": params.chatId,
      "organization.id": orgId,
    });

    throw new Error(OUT_OF_CREDITS);
  }

  try {
    const session = await startSession(params);

    // The handover from the web app to the Trigger.dev worker. Logged on both
    // sides — `trigger/chat.ts` records the turn this starts — so a thread that
    // never streams can be placed on one side of the boundary or the other.
    Sentry.logger.info(Sentry.logger.fmt`Started chat session for game ${params.chatId}`, {
      "game.id": params.chatId,
      duration_ms: elapsed(startedAt),
    });

    return session;
  } catch (error) {
    // Idempotent on (environment, chatId), so this is not a second tab losing
    // a race — it is the session genuinely failing to start, which leaves the
    // player with a composer that does nothing.
    Sentry.logger.error(Sentry.logger.fmt`Could not start chat session for game ${params.chatId}`, {
      "game.id": params.chatId,
      ...describeError(error),
      duration_ms: elapsed(startedAt),
    });

    throw error;
  }
}

/**
 * Pure mint — the transport calls this on a 401/403 to refresh an expired
 * token. Runs on the server, so `TRIGGER_SECRET_KEY` never reaches the browser.
 */
export async function mintGameChatAccessToken(chatId: string) {
  await authorizeGame(chatId, "mintGameChatAccessToken");

  // The transport only calls this after a 401/403, so each one is a token that
  // expired mid-thread. Ordinary once an hour; a burst of them means tokens are
  // being rejected long before they expire.
  Sentry.logger.debug(Sentry.logger.fmt`Minted a chat access token for game ${chatId}`, { "game.id": chatId });

  return createSessionToken(chatId);
}

function createSessionToken(chatId: string) {
  return triggerAuth.createPublicToken({
    scopes: {
      read: { sessions: chatId },
      write: { sessions: chatId },
    },
    expirationTime: "1h",
  });
}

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

async function readChannel(chatId: string, direction: "in" | "out", after?: string) {
  const url = new URL(
    `/realtime/v1/sessions/${encodeURIComponent(chatId)}/${direction}/records`,
    process.env.TRIGGER_API_URL ?? "https://api.trigger.dev",
  );
  if (after !== undefined) url.searchParams.set("afterEventId", after);

  const branch = process.env.TRIGGER_PREVIEW_BRANCH;
  const response = await fetch(url, {
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${process.env.TRIGGER_SECRET_KEY}`,
      ...(branch && { "x-trigger-branch": branch }),
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Could not read the chat channel (${response.status})`);

  return channelRecords.parse(await response.json()).records;
}

export async function restoreGameChat(chatId: string, pendingDelivery?: string) {
  const { game } = await authorizeGame(chatId, "restoreGameChat");
  const messages = game.messages;
  const outcome = savedChatOutcome(messages);
  const openingPrompt =
    !outcome && messages.length === 1 && messages[0].role === "user" && game.chatLastEventId === null;
  const persistedDelivery = !openingPrompt && hasChatDelivery(messages, pendingDelivery);
  const settledPhase = outcome ?? (messages.at(-1)?.role === "user" ? "turnFailed" : "idle");
  const session = await sessions.retrieve(chatId, { retry: { maxAttempts: 1 } }).catch((error: unknown) => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  if (!session) {
    return { messages, phase: openingPrompt ? "start" : settledPhase, received: persistedDelivery } as const;
  }
  if (session.closedAt) return { messages, phase: "sessionClosed", received: persistedDelivery } as const;

  const savedCursor = cursor.safeParse(game.chatLastEventId).data ?? -1;
  const output = await readChannel(chatId, "out", savedCursor > 0 ? String(savedCursor - 1) : undefined);
  const completedTurns = output
    .filter(({ headers }) => headers.some(([name, value]) => name === "trigger-control" && value === "turn-complete"))
    .map(({ seqNum, headers }) => ({
      seqNum,
      resumeFrom: readCursor(headers, "session-in-event-id"),
      observedThrough: readCursor(headers, "session-in-consumed-id"),
    }));
  const savedInputFloor = completedTurns.find(({ seqNum }) => seqNum === savedCursor)?.resumeFrom;
  const input = await readChannel(chatId, "in", savedInputFloor?.toString());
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
  if (openingPrompt && !next) return { messages, phase: "start", received } as const;

  const sessionState: ChatSessionPersistedState = {
    publicAccessToken: game.chatAccessToken || (await createSessionToken(chatId)),
    lastEventId: game.chatLastEventId ?? undefined,
    isStreaming: false,
  };
  if (!next) {
    return { messages, phase: settledPhase, session: sessionState, received } as const;
  }

  const thread = applyChatInput(messages, next.message);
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

  if (!completed && (!run || run.isCompleted)) {
    return { messages: thread, phase: "turnFailed", session: sessionState, received } as const;
  }

  return {
    messages: thread,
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
