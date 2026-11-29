"use client";

import { type DynamicToolUIPart, getToolName, isToolUIPart, type ToolUIPart, type UIMessage } from "ai";
import {
  BoxIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleQuestionMarkIcon,
  Clock3Icon,
  DownloadIcon,
  EllipsisIcon,
  GitForkIcon,
  LinkIcon,
  SquarePenIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { ChatMarkdown, CopyChatText, MessageAction } from "@/components/chat-markdown";
import { copyConversationLink, ForkDialog } from "@/components/conversation-dialogs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageAvatar, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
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
import { ActionTooltip } from "@/components/ui/tooltip";
import { useGameChat } from "@/hooks/use-game-chat";
import { uploadGameAsset } from "@/libs/games/actions";
import { ASK_PLAYER, toolCallPath, toolResultStatus } from "@/libs/games/chat-delivery";
import { type GameMode, readGameChatOptions } from "@/libs/games/chat-options";
import { messageText } from "@/libs/games/conversation";
import { prepareConversationContext } from "@/libs/games/conversation-actions";
import {
  conversationHref,
  type ConversationReference,
  isReferenceContext,
  messageAnchor,
} from "@/libs/games/conversation-reference";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

export function ChatThread({
  gameId,
  title,
  credits,
  initialMessages,
  onRestore,
  onTurnComplete,
}: {
  gameId: string;
  title: string;
  credits: bigint | null;
  initialMessages: UIMessage[];
  onRestore: (messages: UIMessage[], hasPreview: boolean) => void;
  onTurnComplete: (messages: UIMessage[]) => void;
}) {
  const { locale, messages: copy } = useI18n();
  const { chat, conversations } = copy;
  const [prompt, setPrompt] = useState("");
  const [forkAt, setForkAt] = useState<string>();
  const [referenceError, setReferenceError] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [assetError, setAssetError] = useState<
    "invalidAsset" | "assetTooLarge" | "assetTooComplex" | "assetUploadFailed"
  >();

  const outOfCredits = credits !== null && credits <= 0n;
  const { messages, submitMessage, answerQuestion, phase, busy, canStop, reconnect, stopGeneration } = useGameChat({
    gameId,
    initialMessages,
    outOfCredits,
    onRestore,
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

  const composerDisabled = pendingQuestion || outOfCredits || phase === "sessionClosed";
  const showLocalTime = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });

  async function handleSubmit(
    value: string,
    mode: GameMode,
    attachment: FormData | undefined,
    references: ConversationReference[],
  ) {
    setAssetError(undefined);
    setReferenceError(false);
    let context: string | undefined;
    if (references.length) {
      try {
        context = await prepareConversationContext(gameId, references);
      } catch (error) {
        unstable_rethrow(error);
        setReferenceError(true);
        return false;
      }
    }
    let assetPath: string | undefined;
    if (attachment) {
      try {
        const upload = await uploadGameAsset(gameId, attachment);
        if (upload.error) {
          setAssetError(upload.error);
          return false;
        }
        assetPath = upload.path;
      } catch (error) {
        unstable_rethrow(error);
        setAssetError("assetUploadFailed");
        return false;
      }
    }
    void submitMessage(
      value,
      {
        gameboxMode: mode,
        gameboxAsset: assetPath,
        gameboxReferences: references.length ? references : undefined,
      },
      context,
    );
    setPrompt("");
    return true;
  }

  function downloadConversation() {
    const transcript = messages.flatMap((message) => {
      const text = messageText(message);
      const asset = readGameChatOptions(message.metadata)?.gameboxAsset;
      const answer = message.parts.flatMap((part) => {
        if (!isToolUIPart(part) || getToolName(part) !== ASK_PLAYER || part.state !== "output-available") return [];
        const question = askPlayerInput(part.input)?.question;
        const choice = askPlayerAnswer(part.output);
        return question && choice ? [`> ${question}\n>\n> ${choice}`] : [];
      });
      const body = [text, asset && `\`${asset}\``, ...answer].filter(Boolean).join("\n\n");
      if (!body) return [];
      const role = message.role === "user" ? chat.you : "Gamebox";
      return [`## ${role}\n\n${body}`];
    });
    const url = URL.createObjectURL(
      new Blob([[`# ${title}`, ...transcript].join("\n\n") + "\n"], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "gamebox"}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex h-full flex-col">
      <MessageScrollerProvider>
        <MessageLinkScroll gameId={gameId} />
        <MessageScroller className="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
              {messages.map((message) => {
                const text = messageText(message);
                const options = readGameChatOptions(message.metadata);
                const asset = options?.gameboxAsset?.split("/").at(-1);
                const showActions =
                  (text || message.parts.some(isToolUIPart)) &&
                  !(message.role === "assistant" && message.id === lastMessage?.id && busy);
                return (
                  <MessageScrollerItem key={message.id} id={messageAnchor(message.id)} messageId={message.id}>
                    <Message align={message.role === "user" ? "end" : "start"}>
                      {message.role === "assistant" && (
                        <MessageAvatar className="size-7 self-start rounded-md bg-transparent">
                          <Image src="/logo.svg" alt="Gamebox" width={28} height={28} className="size-7" />
                        </MessageAvatar>
                      )}
                      <MessageContent>
                        <Bubble
                          className={message.role === "user" ? "max-w-[90%]" : "w-full"}
                          variant={message.role === "user" ? "secondary" : "ghost"}
                          align={message.role === "user" ? "end" : "start"}
                        >
                          {/* A turn arrives as alternating text and tool parts,
                            one per step, so they stack rather than run together
                            on one line. */}
                          <BubbleContent className="flex flex-col items-start gap-2">
                            {asset && (
                              <span className="flex max-w-full items-center gap-1.5 text-xs" title={asset}>
                                <BoxIcon className="size-3.5 shrink-0" aria-hidden />
                                <span className="truncate">{asset.replace(/-[a-f0-9]{20}\.(?=glb$|gltf$)/, ".")}</span>
                              </span>
                            )}
                            {options?.gameboxReferences?.map((reference, index) => {
                              const href = conversationHref(reference);
                              return (
                                <Link
                                  key={href}
                                  href={href}
                                  prefetch={false}
                                  className="flex items-center gap-1.5 text-xs underline underline-offset-2"
                                >
                                  <LinkIcon className="size-3 shrink-0" aria-hidden />
                                  {conversations.referenceNumber.replace("{number}", String(index + 1))}
                                </Link>
                              );
                            })}
                            {message.parts.map((part, index) => {
                              if (part.type === "text") {
                                if (isReferenceContext(part.text, index)) return null;
                                return message.role === "assistant" ? (
                                  <ChatMarkdown key={index} text={part.text} />
                                ) : (
                                  <span className="whitespace-pre-wrap" key={index}>
                                    {part.text}
                                  </span>
                                );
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
                        {showActions && (
                          <MessageFooter className="gap-1 px-0 group-focus-within/message:opacity-100 group-has-aria-expanded/message:opacity-100 motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100">
                            {showLocalTime && options?.gameboxSentAt && (
                              <time dateTime={options.gameboxSentAt} className="mr-1 tabular-nums">
                                {timeFormat.format(new Date(options.gameboxSentAt))}
                              </time>
                            )}
                            {text && <CopyChatText text={text} />}
                            {text && message.role === "user" && (
                              <MessageAction
                                label={chat.reusePrompt}
                                disabled={composerDisabled}
                                onClick={() => {
                                  setPrompt((current) =>
                                    current.trim() && current !== text ? `${current.trimEnd()}\n\n${text}` : text,
                                  );
                                  inputRef.current?.focus();
                                }}
                              >
                                <SquarePenIcon />
                              </MessageAction>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger render={<MessageAction label={conversations.messageOptions} />}>
                                <EllipsisIcon />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align={message.role === "user" ? "end" : "start"} className="w-48">
                                <DropdownMenuGroup>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      void copyConversationLink(
                                        conversationHref({ gameId, messageId: message.id }),
                                        chat.copied,
                                        chat.copyFailed,
                                      )
                                    }
                                  >
                                    <LinkIcon />
                                    {conversations.copyMessageReference}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => setForkAt(message.id)}>
                                    <GitForkIcon />
                                    {conversations.fork}
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </MessageFooter>
                        )}
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                );
              })}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <ActionTooltip label={chat.scrollToEnd}>
            <MessageScrollerButton aria-label={chat.scrollToEnd} />
          </ActionTooltip>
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
          {status && phase !== "checking" && (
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
          initialMode={
            readGameChatOptions(initialMessages.findLast(({ role }) => role === "user")?.metadata)?.gameboxMode
          }
          inputRef={inputRef}
          value={prompt}
          onValueChange={setPrompt}
          onSubmit={handleSubmit}
          onStop={() => void stopGeneration()}
          streaming={canStop}
          disabled={composerDisabled}
          sendDisabled={busy || needsReconnect}
          placeholder={outOfCredits ? chat.outOfCredits : pendingQuestion ? chat.answerAbove : chat.prompt}
        />
        {assetError && (
          <p role="alert" className="text-sm text-destructive">
            {copy.composer[assetError]}
          </p>
        )}
        {referenceError && (
          <p role="alert" className="text-sm text-destructive">
            {conversations.referenceUnavailable}
          </p>
        )}
        {messages.some((message) => message.role === "user") && (
          <div className="flex items-center gap-2">
            {phase === "checking" && (
              <span aria-hidden className="min-w-0 truncate text-xs text-muted-foreground">
                {chat.checking}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto h-7 px-1.5 text-xs text-muted-foreground pointer-coarse:min-h-11"
              onClick={downloadConversation}
            >
              <DownloadIcon />
              {chat.export}
            </Button>
          </div>
        )}
      </div>
      {forkAt && (
        <ForkDialog reference={{ gameId, messageId: forkAt }} title={title} onClose={() => setForkAt(undefined)} />
      )}
    </div>
  );
}

function noopSubscribe() {
  return () => {};
}

function MessageLinkScroll({ gameId }: { gameId: string }) {
  const { scrollToMessage } = useMessageScroller();
  useEffect(() => {
    let frame = 0;
    function followLink() {
      window.cancelAnimationFrame(frame);
      const match = /^#message-([\w-]+)$/.exec(window.location.hash);
      if (match) frame = window.requestAnimationFrame(() => scrollToMessage(match[1], { align: "center" }));
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", followLink);
    };
  }, [gameId, scrollToMessage]);
  return null;
}

/** One line per tool call: what the agent is doing to the game, and how it went. */
function ToolCallMarker({ part, active = false }: { part: ToolUIPart | DynamicToolUIPart; active?: boolean }) {
  const { messages } = useI18n();
  const { chat } = messages;
  const status = toolCallStatus(part.state);
  const toolName = getToolName(part);
  const verbs = Object.entries(chat.tools).find(([name]) => name === toolName)?.[1] ?? chat.working;
  const target = toolCallPath(part.input);
  const assetStatus = toolResultStatus(part);
  const failed =
    status === "failed" || assetStatus === "failed" || assetStatus === "needs_changes" || assetStatus === "unavailable";
  const running = status === "active" && active;

  return (
    <Marker
      className={cn("w-fit max-w-full text-xs", failed && "text-destructive")}
      title={part.state === "output-error" ? part.errorText : undefined}
    >
      <MarkerIcon>
        {running ? <Spinner aria-hidden="true" /> : status === "done" && !failed ? <CheckIcon /> : <CircleAlertIcon />}
      </MarkerIcon>
      <MarkerContent>
        {status === "done" && !failed ? verbs.done : verbs.active}
        {target && <span className="ml-1 text-foreground">{target}</span>}
        {failed && ` (${chat.toolFailed})`}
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
            <QuestionnaireSubmit size="sm">{chat.submitAnswer}</QuestionnaireSubmit>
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
 * Tool input is `unknown` here, and mid-stream it is a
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
