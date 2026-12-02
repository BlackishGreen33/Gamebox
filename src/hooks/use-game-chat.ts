"use client";

import { useChat } from "@ai-sdk/react";
import * as Sentry from "@sentry/nextjs";
import type { ChatSessionPersistedState, TriggerChatTransport } from "@trigger.dev/sdk/chat";
import { type ChatTransport, type UIMessage, type UIMessageChunk, validateUIMessages } from "ai";
import { hc } from "hono/client";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatRecoveryRoute } from "@/app/api/games/[id]/chat/route";
import { mintGameChatAccessToken, startGameChatSession } from "@/libs/games/chat-actions";
import {
  applyChatInput,
  ASK_PLAYER,
  chatDeliveryId,
  pendingChatDeliveryId,
  readChatInput,
  restoreAssistantParts,
  savedChatOutcome,
} from "@/libs/games/chat-delivery";
import type { GameChatOptions } from "@/libs/games/chat-options";
import { describeError } from "@/libs/observability";
import type { gameChat } from "@/trigger/chat";

const recoverChat = hc<ChatRecoveryRoute>("").api.games[":id"].chat.$get;
const STREAM_STATUS_INTERVAL_MS = 20_000;
const FIRST_CHUNK_TIMEOUT_MS = 60_000;
const STREAM_STALL_TIMEOUT_MS = 120_000;

type ChatPhase =
  | "idle"
  | "checking"
  | "sending"
  | "queued"
  | "waitingForWorker"
  | "generating"
  | "stopping"
  | "stopped"
  | "stopFailed"
  | "sendUnconfirmed"
  | "connectionLost"
  | "turnFailed"
  | "sessionClosed";

export function useGameChat({
  gameId,
  initialMessages,
  outOfCredits,
  onRestore,
  onTurnComplete,
}: {
  gameId: string;
  initialMessages: UIMessage[];
  outOfCredits: boolean;
  onRestore: (messages: UIMessage[], hasPreview: boolean) => void;
  onTurnComplete: (messages: UIMessage[]) => void;
}) {
  const [phase, setPhase] = useState<ChatPhase>("checking");
  const [allowOpeningTurn] = useState(!outOfCredits);
  const [mayHaveActiveTurn] = useState(
    () => savedChatOutcome(initialMessages) === undefined && pendingChatDeliveryId(initialMessages) !== undefined,
  );
  const [replayBase, setReplayBase] = useState<UIMessage>();
  const delivery = useRef({
    confirmed: false,
    waitingForWorker: false,
    lastChunkAt: 0,
    agentFailed: false,
    completed: false,
  });
  const unsent = useRef<UIMessage | undefined>(undefined);
  const onPromptDelivered = useRef<(() => void) | undefined>(undefined);
  const stopping = useRef(false);
  const recovery = useRef<AbortController | null>(null);
  const transport = useRef<TriggerChatTransport | undefined>(undefined);
  const restoredSession = useRef<ChatSessionPersistedState | undefined>(undefined);

  const confirmDelivery = useCallback(() => {
    unsent.current = undefined;
    const delivered = onPromptDelivered.current;
    onPromptDelivered.current = undefined;
    delivered?.();
  }, []);

  const loadTransport = useCallback(async () => {
    if (transport.current) return transport.current;

    const { TriggerChatTransport } = await import("@trigger.dev/sdk/chat");
    const session = restoredSession.current;
    transport.current ??= new TriggerChatTransport({
      task: "game-chat" satisfies typeof gameChat.id,
      sessions: session && { [gameId]: session },
      accessToken: ({ chatId }) => mintGameChatAccessToken(chatId),
      startSession: ({ chatId }) => startGameChatSession({ chatId }),
      fetch: (url, init, { endpoint }) => {
        if (endpoint !== "in") return fetch(url, init);

        const partId = chatDeliveryId(readChatInput(init.body));
        const headers = new Headers(init.headers);
        if (partId) headers.set("X-Part-Id", partId);
        return fetch(url, { ...init, headers, signal: AbortSignal.timeout(15_000) });
      },
      onEvent(event) {
        switch (event.type) {
          case "message-sent":
            if (event.source === "stop") return;
            confirmDelivery();
            delivery.current.confirmed = true;
            setPhase(delivery.current.waitingForWorker ? "waitingForWorker" : "queued");
            break;
          case "run-pending-version":
            delivery.current.waitingForWorker = true;
            if (delivery.current.confirmed && !stopping.current) setPhase("waitingForWorker");
            break;
          case "first-chunk":
            if (!stopping.current) setPhase("generating");
            break;
          case "turn-completed":
            delivery.current.completed = true;
            break;
          case "session-closed":
            setPhase("sessionClosed");
            break;
        }
      },
    });
    restoredSession.current = undefined;
    return transport.current;
  }, [confirmDelivery, gameId]);

  const preloadTransport = useCallback(() => {
    void loadTransport().catch(() => {});
  }, [loadTransport]);

  function observe(stream: ReadableStream<UIMessageChunk>) {
    const currentDelivery = delivery.current;
    return stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          currentDelivery.lastChunkAt = performance.now();
          if (chunk.type === "error") currentDelivery.agentFailed = true;
          controller.enqueue(chunk);
        },
      }),
    );
  }

  const chatTransport: ChatTransport<UIMessage> = {
    resumeStreamIsReplay: true,
    sendMessages: async ({ abortSignal, ...options }) => {
      unsent.current = options.messages.at(-1);
      delivery.current = {
        confirmed: false,
        waitingForWorker: false,
        lastChunkAt: 0,
        agentFailed: false,
        completed: false,
      };
      setPhase("sending");

      const readyTransport = await loadTransport();
      abortSignal?.throwIfAborted();
      // AI SDK stops its local reader on unmount. Give Trigger only the
      // stream cancellation so leaving the page doesn't request a remote stop.
      const stream = await readyTransport.sendMessages({ ...options, abortSignal: undefined });
      if (abortSignal?.aborted) await stream.cancel();
      return observe(stream);
    },
    reconnectToStream: async (options) => {
      const stream = await transport.current?.reconnectToStream(options);
      return stream ? observe(stream) : null;
    },
  };

  const { messages, setMessages, sendMessage, addToolOutput, resumeStream, stop, status } = useChat({
    id: gameId,
    messages: initialMessages,
    transport: chatTransport,
    throttle: 50,
    onError: (error) => {
      Sentry.captureException(error, { tags: { "game.id": gameId }, extra: describeError(error) });
      setPhase((current) => {
        if (current === "sessionClosed") return current;
        if (delivery.current.agentFailed) return "turnFailed";
        return delivery.current.confirmed ? "connectionLost" : "sendUnconfirmed";
      });
    },
    onFinish: ({ isAbort, isError, messages: latestMessages }) => {
      if (isAbort || stopping.current) return;
      if (isError) {
        if (delivery.current.agentFailed) onTurnComplete(restoreAssistantParts(latestMessages, replayBase));
        return;
      }
      if (!delivery.current.completed) {
        setPhase((current) => (current === "sessionClosed" ? current : "connectionLost"));
        return;
      }

      setPhase((current) => {
        if (current === "sessionClosed") return current;
        return unsent.current ? "sendUnconfirmed" : "idle";
      });
      onTurnComplete(restoreAssistantParts(latestMessages, replayBase));
    },
  });

  const recover = useCallback(
    async (signal: AbortSignal, mayStart: boolean, resend = false) => {
      try {
        const pending = unsent.current;
        const pendingId = chatDeliveryId(pending);
        const response = await recoverChat(
          { param: { id: gameId }, query: { pendingDelivery: pendingId } },
          { init: { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) } },
        );
        if (!response.ok) throw new Error(`Chat recovery failed (${response.status})`);
        const snapshot = await response.json();

        if (snapshot.phase === "sessionClosed") {
          if (!signal.aborted) setPhase("sessionClosed");
          return;
        }

        const restoredMessages = snapshot.messages.length
          ? await validateUIMessages({ messages: snapshot.messages })
          : [];
        if (signal.aborted) return;

        const session = "session" in snapshot ? snapshot.session : undefined;
        onRestore(restoredMessages, snapshot.hasPreview);
        if (!transport.current) restoredSession.current = session;
        else if (session) transport.current.setSession(gameId, session);

        if (pending && pendingId && !snapshot.received && !session?.isStreaming) {
          const thread = applyChatInput(restoredMessages, pending);
          if (resend && chatDeliveryId(thread.at(-1)) === pendingId) {
            setReplayBase(undefined);
            setMessages(thread);
            void sendMessage();
          } else {
            setPhase("sendUnconfirmed");
          }
          return;
        }

        if (snapshot.received) confirmDelivery();
        setMessages(restoredMessages);
        setReplayBase(undefined);

        if (snapshot.phase === "start") {
          if (mayStart) void sendMessage();
          else setPhase("idle");
          return;
        }
        if (!session?.isStreaming) {
          setPhase(snapshot.phase);
          return;
        }

        await loadTransport();
        if (signal.aborted) return;
        const last = restoredMessages.at(-1);
        setReplayBase(last?.role === "assistant" ? last : undefined);
        delivery.current = {
          confirmed: true,
          waitingForWorker: snapshot.phase === "waitingForWorker",
          lastChunkAt: 0,
          agentFailed: false,
          completed: false,
        };
        setPhase(snapshot.phase);
        await resumeStream();
        if (!signal.aborted && !delivery.current.completed && !delivery.current.agentFailed && !stopping.current) {
          setPhase((current) =>
            current === "queued" || current === "waitingForWorker" || current === "generating"
              ? "connectionLost"
              : current,
          );
        }
      } catch (error) {
        if (signal.aborted) return;
        Sentry.captureException(error, { tags: { "game.id": gameId } });
        setPhase(unsent.current ? "sendUnconfirmed" : "connectionLost");
      }
    },
    [confirmDelivery, gameId, loadTransport, onRestore, resumeStream, sendMessage, setMessages],
  );

  useEffect(() => {
    const controller = new AbortController();
    recovery.current = controller;
    void recover(controller.signal, allowOpeningTurn);
    if (mayHaveActiveTurn) preloadTransport();
    return () => controller.abort();
  }, [allowOpeningTurn, mayHaveActiveTurn, preloadTransport, recover]);

  const waitingForOutput = phase === "queued" || phase === "waitingForWorker" || phase === "generating";
  useEffect(() => {
    if (!waitingForOutput || !delivery.current.confirmed) return;

    const currentDelivery = delivery.current;
    const controller = new AbortController();
    const stillWaiting = () =>
      !controller.signal.aborted &&
      delivery.current === currentDelivery &&
      !currentDelivery.completed &&
      !currentDelivery.agentFailed &&
      !stopping.current;

    function endWait(nextPhase: "connectionLost" | "turnFailed") {
      controller.abort();
      setPhase(nextPhase);
      void stop();
    }

    // Trigger can keep a pending run open beyond its queue TTL. Stop reading locally so it can still be resumed.
    const waitStartedAt = performance.now();
    let silenceTimer = window.setTimeout(checkSilence, FIRST_CHUNK_TIMEOUT_MS);
    function checkSilence() {
      if (!stillWaiting()) return;
      const { lastChunkAt } = currentDelivery;
      const timeout = lastChunkAt ? STREAM_STALL_TIMEOUT_MS : FIRST_CHUNK_TIMEOUT_MS;
      const remaining = timeout - (performance.now() - (lastChunkAt || waitStartedAt));
      if (remaining <= 0) endWait("connectionLost");
      else silenceTimer = window.setTimeout(checkSilence, remaining);
    }

    let timer = window.setTimeout(checkStreamStatus, STREAM_STATUS_INTERVAL_MS);
    async function checkStreamStatus() {
      if (!stillWaiting()) return;
      const inputSeq = transport.current?.getSession(gameId)?.activeInputSeq;
      const { lastChunkAt } = currentDelivery;
      if (inputSeq !== undefined && performance.now() - (lastChunkAt || waitStartedAt) >= STREAM_STATUS_INTERVAL_MS) {
        try {
          const response = await recoverChat(
            { param: { id: gameId }, query: {} },
            { init: { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) } },
          );
          if (response.ok) {
            const snapshot = await response.json();
            if (
              "failedInputSeq" in snapshot &&
              snapshot.failedInputSeq === inputSeq &&
              transport.current?.getSession(gameId)?.activeInputSeq === inputSeq &&
              currentDelivery.lastChunkAt === lastChunkAt &&
              stillWaiting()
            ) {
              endWait("turnFailed");
              return;
            }
          }
        } catch {
          // A missed status check does not change the live stream.
        }
      }
      if (stillWaiting()) timer = window.setTimeout(checkStreamStatus, STREAM_STATUS_INTERVAL_MS);
    }

    return () => {
      controller.abort();
      window.clearTimeout(silenceTimer);
      window.clearTimeout(timer);
    };
  }, [gameId, stop, waitingForOutput]);

  async function reconnect(resend = false) {
    const signal = recovery.current?.signal;
    if (!signal) return;
    setPhase("checking");
    await stop();
    if (signal.aborted) return;
    // The Trigger reader can still be unwinding when the AI SDK finishes stopping.
    transport.current?.dispose();
    await recover(signal, !outOfCredits, resend);
  }

  async function stopGeneration() {
    if (stopping.current) return;
    stopping.current = true;
    setPhase("stopping");
    const sent = await transport.current?.stopGeneration(gameId);
    if (sent) await stop();
    stopping.current = false;
    setPhase((current) => {
      if (current === "sessionClosed") return current;
      if (delivery.current.completed) return "idle";
      if (!sent && current === "connectionLost") return current;
      return sent ? "stopped" : "stopFailed";
    });
    if (sent || delivery.current.completed) onTurnComplete(restoreAssistantParts(messages, replayBase));
  }

  async function answerQuestion(toolCallId: string, option: { id: string; label: string }) {
    setPhase("sending");
    keepReplayedParts();
    await addToolOutput({ tool: ASK_PLAYER, toolCallId, output: { optionId: option.id, label: option.label } });
    await sendMessage();
  }

  function keepReplayedParts() {
    if (replayBase) {
      setMessages((current) => restoreAssistantParts(current, replayBase));
      setReplayBase(undefined);
    }
  }

  function submitMessage(
    text: string,
    metadata: GameChatOptions,
    context: string | undefined,
    onDelivered: () => void,
  ) {
    keepReplayedParts();
    onPromptDelivered.current = onDelivered;
    return sendMessage({
      parts: [{ type: "text", text }, ...(context ? [{ type: "text" as const, text: context }] : [])],
      metadata: { ...metadata, gameboxSentAt: new Date().toISOString() },
    });
  }

  const streaming = status === "submitted" || status === "streaming";
  const busy = streaming || phase === "checking" || phase === "sending" || phase === "stopping";
  const canStop =
    phase === "queued" ||
    phase === "waitingForWorker" ||
    phase === "generating" ||
    (phase === "stopFailed" && streaming);

  return {
    messages: restoreAssistantParts(messages, replayBase),
    preloadTransport,
    submitMessage,
    answerQuestion,
    phase,
    busy,
    canStop,
    reconnect,
    stopGeneration,
  };
}
