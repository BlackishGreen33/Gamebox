"use client";

import { type DynamicToolUIPart, getToolName, isToolUIPart, type ToolUIPart, type UIMessage } from "ai";
import { CheckIcon, CircleAlertIcon, CircleQuestionMarkIcon, Clock3Icon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageAvatar, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireItem,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { Spinner } from "@/components/ui/spinner";
import { useGameChat } from "@/hooks/use-game-chat";
import { ASK_PLAYER } from "@/libs/games/chat-delivery";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

export function ChatThread({
  gameId,
  credits,
  initialMessages,
  modelId,
  onTurnComplete,
}: {
  gameId: string;
  credits: bigint | null;
  initialMessages: UIMessage[];
  modelId?: string;
  onTurnComplete: () => void;
}) {
  const { messages: copy } = useI18n();
  const { chat } = copy;
  const [prompt, setPrompt] = useState("");

  const outOfCredits = credits !== null && credits <= 0n;
  const { messages, submitMessage, answerQuestion, phase, busy, canStop, reconnect, stopGeneration } = useGameChat({
    gameId,
    initialMessages,
    outOfCredits,
    onTurnComplete,
  });

  const lastMessage = messages.at(-1);
  const pendingQuestion = Boolean(
    lastMessage?.parts.some(
      (part) => isToolUIPart(part) && getToolName(part) === ASK_PLAYER && part.state === "input-available",
    ),
  );
  const canAnswer =
    pendingQuestion && !outOfCredits && !busy && (phase === "idle" || phase === "stopped" || phase === "turnFailed");
  const needsReconnect = phase === "connectionLost" || phase === "sendUnconfirmed";
  const status = phase === "idle" ? (pendingQuestion ? chat.waitingForAnswer : "") : chat[phase];
  const inBackground = phase === "waitingForWorker" || phase === "queued" || phase === "generating";

  function handleSubmit(value: string) {
    void submitMessage(value);
    setPrompt("");
  }

  return (
    <div className="flex h-full flex-col">
      <MessageScrollerProvider>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
              {messages.map((message) => (
                <MessageScrollerItem key={message.id} messageId={message.id}>
                  <Message align={message.role === "user" ? "end" : "start"}>
                    {message.role === "assistant" && (
                      <MessageAvatar className="size-8 self-start rounded-lg bg-transparent">
                        <Image src="/logo.svg" alt="Gamebox" width={32} height={32} className="size-8" />
                      </MessageAvatar>
                    )}
                    <MessageContent>
                      <Bubble
                        variant={message.role === "user" ? "secondary" : "ghost"}
                        align={message.role === "user" ? "end" : "start"}
                      >
                        {/* A turn arrives as alternating text and tool parts,
                            one per step, so they stack rather than run together
                            on one line. */}
                        <BubbleContent className="flex flex-col items-start gap-2">
                          {message.parts.map((part, index) => {
                            if (part.type === "text") {
                              return <span key={index}>{part.text}</span>;
                            }

                            // The one tool the player answers rather than
                            // the sandbox: it gets a question card, not a
                            // line in the log.
                            if (isToolUIPart(part) && getToolName(part) === ASK_PLAYER) {
                              return (
                                <AskPlayerCard
                                  key={part.toolCallId}
                                  part={part}
                                  active={message.id === lastMessage?.id && busy}
                                  onAnswer={
                                    canAnswer && message.id === lastMessage?.id
                                      ? (option) => void answerQuestion(part.toolCallId, option)
                                      : undefined
                                  }
                                />
                              );
                            }

                            // Covers both halves of a call: the part starts as
                            // the tool call and becomes the result in place, so
                            // one marker tracks it from start to finish.
                            if (isToolUIPart(part)) {
                              return (
                                <ToolCallMarker
                                  key={part.toolCallId}
                                  part={part}
                                  active={message.id === lastMessage?.id && busy}
                                />
                              );
                            }

                            return null;
                          })}
                        </BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton aria-label={chat.scrollToEnd} />
        </MessageScroller>
      </MessageScrollerProvider>
      <div className="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-3 px-4 pb-4">
        {outOfCredits && !busy && (
          <Alert>
            <CircleAlertIcon />
            <AlertTitle>{chat.outOfCredits}</AlertTitle>
            <AlertDescription>
              <p>
                {chat.creditNotice}{" "}
                <Link href="/billing" className="underline underline-offset-4">
                  {chat.openBilling}
                </Link>
              </p>
            </AlertDescription>
          </Alert>
        )}
        <p role="status" className="sr-only">
          {status}
        </p>
        <div className="empty:hidden">
          {status && (
            <div className="flex items-start gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-sm">
              {phase === "waitingForWorker" || phase === "queued" ? (
                <Clock3Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              ) : busy ? (
                <Spinner aria-hidden className="mt-0.5 shrink-0 text-primary" />
              ) : needsReconnect || phase === "turnFailed" || phase === "stopFailed" ? (
                <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
              ) : null}
              <div className="min-w-0">
                <p className="font-medium">{status}</p>
                {inBackground && <p className="mt-0.5 text-xs text-muted-foreground">{chat.workingInBackground}</p>}
                {phase === "turnFailed" && !canAnswer && (
                  <p className="mt-0.5 text-xs text-muted-foreground">{chat.continueAfterFailure}</p>
                )}
              </div>
            </div>
          )}
        </div>
        {needsReconnect && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => reconnect()}>
              {chat.reconnect}
            </Button>
            {phase === "sendUnconfirmed" && (
              <Button variant="outline" size="sm" onClick={() => reconnect(true)} disabled={outOfCredits}>
                {chat.retrySend}
              </Button>
            )}
          </div>
        )}
        <ChatComposer
          value={prompt}
          onValueChange={setPrompt}
          onSubmit={handleSubmit}
          onStop={() => void stopGeneration()}
          modelId={modelId}
          streaming={canStop}
          disabled={busy || pendingQuestion || outOfCredits || needsReconnect || phase === "sessionClosed"}
          placeholder={outOfCredits ? chat.outOfCredits : pendingQuestion ? chat.answerAbove : chat.prompt}
        />
      </div>
    </div>
  );
}

/** One line per tool call: what the agent is doing to the game, and how it went. */
function ToolCallMarker({ part, active = false }: { part: ToolUIPart | DynamicToolUIPart; active?: boolean }) {
  const { messages } = useI18n();
  const { chat } = messages;
  const status = toolCallStatus(part.state);
  const toolName = getToolName(part);
  const verbs = Object.entries(chat.tools).find(([name]) => name === toolName)?.[1] ?? chat.working;
  const target = toolCallTarget(part.input);
  const running = status === "active" && active;

  return (
    <Marker
      className={cn("w-fit max-w-full text-xs", status === "failed" && "text-destructive")}
      title={part.state === "output-error" ? part.errorText : undefined}
    >
      <MarkerIcon>
        {running ? <Spinner aria-hidden="true" /> : status === "done" ? <CheckIcon /> : <CircleAlertIcon />}
      </MarkerIcon>
      <MarkerContent>
        {status === "active" ? verbs.active : verbs.done}
        {target && <span className="ml-1 text-foreground">{target}</span>}
        {status === "failed" && ` (${chat.toolFailed})`}
        {status === "active" && !running && ` (${chat.toolInterrupted})`}
      </MarkerContent>
    </Marker>
  );
}

/**
 * The three states worth showing, out of the seven a tool part moves through.
 *
 * Everything before an output exists — streaming input, a complete call still
 * waiting, an approval round-trip — reads the same way to someone watching:
 * the agent is working on it. A denied call is a call that produced nothing,
 * so it lands with the errors.
 */
function toolCallStatus(state: ToolUIPart["state"] | DynamicToolUIPart["state"]): "active" | "done" | "failed" {
  switch (state) {
    case "output-available":
      return "done";
    case "output-error":
    case "output-denied":
      return "failed";
    default:
      return "active";
  }
}

/**
 * The file a call is about, when it names one.
 *
 * The thread is rendered from untyped `UIMessage`s, so the input arrives as
 * `unknown` — and mid-stream it is a partial object that may not have reached
 * `path` yet, which is the same "no target to show" case as a tool that takes
 * none.
 */
function toolCallTarget(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || !("path" in input)) {
    return undefined;
  }

  const { path } = input as { path?: unknown };

  return typeof path === "string" && path !== "" ? path : undefined;
}

/**
 * The name the question submits under.
 *
 * The primitive is built for a run of questions and reads answers off the form
 * by item name; a card holds exactly one, so one constant name covers it.
 */
const ASK_ITEM = "answer";

type AskPlayerOption = { id: string; label: string; description?: string };

/**
 * The agent's question, waiting on an answer from the player.
 *
 * The tool has no `execute`, so the turn ends here with the call unresolved
 * and the run suspended. Answering updates the tool output and submits that
 * choice to the session.
 *
 * `onAnswer` is what makes the card live. Without it the question is history:
 * one the turn has already moved past, or one on a message too old to patch.
 */
function AskPlayerCard({
  part,
  active,
  onAnswer,
}: {
  part: ToolUIPart | DynamicToolUIPart;
  active: boolean;
  onAnswer?: (option: AskPlayerOption) => void;
}) {
  const { messages } = useI18n();
  const { chat } = messages;
  const asked = askPlayerInput(part.input);

  // Nothing to put to anyone until the whole question has arrived — the input
  // streams in a token at a time, and a call that failed outright never asked
  // anything. Both read as an ordinary call in the log.
  if (!asked || part.state === "input-streaming") {
    return <ToolCallMarker part={part} active={active} />;
  }

  if (part.state === "output-error" || part.state === "output-denied") {
    return <ToolCallMarker part={part} active={active} />;
  }

  const questionLabel = Object.entries(chat.questions).find(([name]) => name === asked.dimension)?.[1] ?? chat.question;
  const answered = part.state === "output-available" ? askPlayerAnswer(part.output) : undefined;

  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-xl border bg-card p-3 motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 sm:p-4">
      <Marker>
        <MarkerIcon>
          <CircleQuestionMarkIcon />
        </MarkerIcon>
        <MarkerContent>{questionLabel}</MarkerContent>
      </Marker>

      {onAnswer && part.state === "input-available" ? (
        <Questionnaire
          shortcuts="letters"
          onSubmit={(event) => {
            // The primitive validates first and only calls this once an option
            // is picked; without this the form would navigate the page.
            event.preventDefault();

            const picked = new FormData(event.currentTarget).get(ASK_ITEM);
            const option = asked.options.find(({ id }) => id === picked);

            if (option) {
              onAnswer(option);
            }
          }}
        >
          <QuestionnaireItem name={ASK_ITEM} required>
            <QuestionnaireTitle>{asked.question}</QuestionnaireTitle>
            <QuestionnaireChoices>
              {asked.options.map((option) => (
                <QuestionnaireChoice key={option.id} value={option.id}>
                  {option.label}
                  {option.description && (
                    <QuestionnaireChoiceDescription>{option.description}</QuestionnaireChoiceDescription>
                  )}
                </QuestionnaireChoice>
              ))}
            </QuestionnaireChoices>
            <QuestionnaireError>{chat.chooseAnswer}</QuestionnaireError>
          </QuestionnaireItem>
          <QuestionnaireActions>
            <QuestionnaireSubmit size="sm">{chat.buildThis}</QuestionnaireSubmit>
          </QuestionnaireActions>
        </Questionnaire>
      ) : (
        // Settled: the options were a way to answer, and once answered they
        // are noise. What stays is what was asked and what was picked.
        <div className="flex flex-col gap-2">
          <p className="font-heading text-base leading-snug font-medium text-pretty">{asked.question}</p>
          <Marker>
            <MarkerIcon>{answered ? <CheckIcon /> : <CircleAlertIcon />}</MarkerIcon>
            <MarkerContent>
              {answered ? <span className="text-foreground">{answered}</span> : chat.unanswered}
            </MarkerContent>
          </Marker>
        </div>
      )}
    </div>
  );
}

/**
 * A question, once the whole of one has arrived.
 *
 * Read defensively for the same reason as `toolCallTarget`: the thread renders
 * untyped `UIMessage`s, so the input is `unknown` here, and mid-stream it is a
 * partial object that may hold half a question and one option so far. Anything
 * short of a question with two options to answer it isn't askable yet.
 */
function askPlayerInput(input: unknown): {
  dimension?: string;
  question: string;
  options: AskPlayerOption[];
} | null {
  if (typeof input !== "object" || input === null) {
    return null;
  }

  const { dimension, question, options } = input as {
    dimension?: unknown;
    question?: unknown;
    options?: unknown;
  };

  if (typeof question !== "string" || question === "") {
    return null;
  }

  const parsed = (Array.isArray(options) ? options : []).flatMap((option): AskPlayerOption[] => {
    if (typeof option !== "object" || option === null) {
      return [];
    }

    const { id, label, description } = option as {
      id?: unknown;
      label?: unknown;
      description?: unknown;
    };

    if (typeof id !== "string" || id === "" || typeof label !== "string") {
      return [];
    }

    return [
      {
        id,
        label,
        description: typeof description === "string" ? description : undefined,
      },
    ];
  });

  if (parsed.length < 2) {
    return null;
  }

  return {
    dimension: typeof dimension === "string" ? dimension : undefined,
    question,
    options: parsed,
  };
}

/** The label of the option the player picked, out of the tool's output. */
function askPlayerAnswer(output: unknown): string | undefined {
  if (typeof output !== "object" || output === null) {
    return undefined;
  }

  const { label } = output as { label?: unknown };

  return typeof label === "string" && label !== "" ? label : undefined;
}
