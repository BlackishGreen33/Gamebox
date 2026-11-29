"use client";

import { useChat } from "@ai-sdk/react";
import * as Sentry from "@sentry/nextjs";
import type { ChatTransportEvent } from "@trigger.dev/sdk/chat";
import { useTriggerChatTransport } from "@trigger.dev/sdk/chat/react";
import { type ChatTransport, getToolName, isToolUIPart, type UIMessage, type UIMessageChunk } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";

import { mintGameChatAccessToken, restoreGameChat, startGameChatSession } from "@/libs/games/chat-actions";
import {
  applyChatInput,
  ASK_PLAYER,
  chatDeliveryId,
  readChatInput,
  restoreAssistantParts,
} from "@/libs/games/chat-delivery";
import type { GameChatOptions } from "@/libs/games/chat-options";
import { describeError } from "@/libs/observability";
import type { gameChat } from "@/trigger/chat";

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
  onTurnComplete,
}: {
  gameId: string;
  initialMessages: UIMessage[];
  outOfCredits: boolean;
  onTurnComplete: (previewChanged: boolean) => void;
}) {
  const [phase, setPhase] = useState<ChatPhase>("checking");
  const [allowOpeningTurn] = useState(!outOfCredits);
  const [replayBase, setReplayBase] = useState<UIMessage>();
  const delivery = useRef({ confirmed: false, waitingForWorker: false, agentFailed: false, completed: false });
  const unsent = useRef<UIMessage | undefined>(undefined);
  const stopping = useRef(false);

  const transport = useTriggerChatTransport<typeof gameChat>({
    task: "game-chat",
    accessToken: ({ chatId }) => mintGameChatAccessToken(chatId),
    startSession: ({ chatId }) => startGameChatSession({ chatId }),
    fetch: (url, init, { endpoint }) => {
      if (endpoint !== "in") return fetch(url, init);

      const partId = chatDeliveryId(readChatInput(init.body));
      const headers = new Headers(init.headers);
      if (partId) headers.set("X-Part-Id", partId);
      return fetch(url, { ...init, headers, signal: AbortSignal.timeout(15_000) });
    },
    onEvent: (event: ChatTransportEvent) => {
      switch (event.type) {
        case "message-sent":
          if (event.source === "stop") return;
          unsent.current = undefined;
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

  function observe(stream: ReadableStream<UIMessageChunk>) {
    return stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          if (chunk.type === "error") delivery.current.agentFailed = true;
          controller.enqueue(chunk);
        },
      }),
    );
  }

  const chatTransport: ChatTransport<UIMessage> = {
    resumeStreamIsReplay: true,
    sendMessages: async ({ abortSignal, ...options }) => {
      unsent.current = options.messages.at(-1);
      delivery.current = { confirmed: false, waitingForWorker: false, agentFailed: false, completed: false };
      setPhase("sending");

      // AI SDK stops its local reader on unmount. Give Trigger only the
      // stream cancellation so leaving the page doesn't request a remote stop.
      const stream = await transport.sendMessages({ ...options, abortSignal: undefined });
      if (abortSignal?.aborted) await stream.cancel();
      return observe(stream);
    },
    reconnectToStream: async (options) => {
      const stream = await transport.reconnectToStream(options);
      return stream && observe(stream);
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
    onFinish: ({ isAbort, isError, message }) => {
      if (isAbort || stopping.current) return;
      if (isError) {
        if (delivery.current.agentFailed) onTurnComplete(true);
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
      onTurnComplete(
        message.parts.some((part) => {
          if (!isToolUIPart(part) || part.state !== "output-available") return false;
          switch (getToolName(part)) {
            case "write_file":
            case "replace_text":
            case "delete_file":
              return true;
            case "create_blender_asset":
            case "optimize_blender_asset": {
              const { output } = part;
              return Boolean(output && typeof output === "object" && "status" in output && output.status === "ready");
            }
            default:
              return false;
          }
        }),
      );
    },
  });

  const recover = useCallback(
    async (isCurrent: () => boolean, mayStart: boolean, resend = false) => {
      try {
        const pending = unsent.current;
        const pendingId = chatDeliveryId(pending);
        const snapshot = await restoreGameChat(gameId, pendingId);
        if (!isCurrent()) return;

        if (snapshot.phase === "sessionClosed") {
          setPhase("sessionClosed");
          return;
        }

        if (snapshot.session) transport.setSession(gameId, snapshot.session);

        if (pending && pendingId && !snapshot.received && !snapshot.session?.isStreaming) {
          const thread = applyChatInput(snapshot.messages, pending);
          if (resend && chatDeliveryId(thread.at(-1)) === pendingId) {
            setReplayBase(undefined);
            setMessages(thread);
            void sendMessage();
          } else {
            setPhase("sendUnconfirmed");
          }
          return;
        }

        if (snapshot.received) unsent.current = undefined;
        setMessages(snapshot.messages);
        setReplayBase(undefined);

        if (snapshot.phase === "start") {
          if (mayStart) {
            void sendMessage();
          } else {
            setPhase("idle");
          }
        } else {
          setPhase(snapshot.phase);
          if (snapshot.session?.isStreaming) {
            const last = snapshot.messages.at(-1);
            setReplayBase(last?.role === "assistant" ? last : undefined);
            delivery.current = {
              confirmed: true,
              waitingForWorker: snapshot.phase === "waitingForWorker",
              agentFailed: false,
              completed: false,
            };
            await resumeStream();
            if (isCurrent() && !delivery.current.completed && !delivery.current.agentFailed && !stopping.current) {
              setPhase((current) =>
                current === "queued" || current === "waitingForWorker" || current === "generating"
                  ? "connectionLost"
                  : current,
              );
            }
          }
        }
      } catch (error) {
        if (!isCurrent()) return;
        Sentry.captureException(error, { tags: { "game.id": gameId } });
        setPhase(unsent.current ? "sendUnconfirmed" : "connectionLost");
      }
    },
    [gameId, resumeStream, sendMessage, setMessages, transport],
  );

  useEffect(() => {
    let mounted = true;
    void recover(() => mounted, allowOpeningTurn);
    return () => {
      mounted = false;
    };
  }, [allowOpeningTurn, recover]);

  async function reconnect(resend = false) {
    setPhase("checking");
    await stop();
    await recover(() => true, !outOfCredits, resend);
  }

  async function stopGeneration() {
    if (stopping.current) return;
    stopping.current = true;
    setPhase("stopping");
    const sent = await transport.stopGeneration(gameId);
    if (sent) await stop();
    stopping.current = false;
    setPhase((current) => {
      if (current === "sessionClosed") return current;
      if (delivery.current.completed) return "idle";
      if (!sent && current === "connectionLost") return current;
      return sent ? "stopped" : "stopFailed";
    });
    if (sent || delivery.current.completed) onTurnComplete(true);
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

  function submitMessage(text: string, metadata: GameChatOptions) {
    keepReplayedParts();
    return sendMessage({ text, metadata });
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
    submitMessage,
    answerQuestion,
    phase,
    busy,
    canStop,
    reconnect,
    stopGeneration,
  };
}
