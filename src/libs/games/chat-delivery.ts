import { type DynamicToolUIPart, getToolName, isToolUIPart, type ToolUIPart, type UIMessage } from "ai";
import { z } from "zod";

import { readGameChatOptions } from "@/libs/games/chat-options";
import { isReferenceContext } from "@/libs/games/conversation-reference";

export const ASK_PLAYER = "ask_player";
export const MAX_CUSTOM_ANSWER_LENGTH = 2000;

export const askPlayerAnswerSchema = z
  .object({
    optionId: z.string().describe("The selected option ID, or an empty string for a written answer."),
    label: z.string().describe("The selected option label or the player's written answer."),
  })
  .refine(
    ({ optionId, label }) =>
      optionId !== "" || (label === label.trim() && label.length > 0 && label.length <= MAX_CUSTOM_ANSWER_LENGTH),
    { path: ["label"], message: "Invalid written answer" },
  );

export function toolCallPath(input: unknown) {
  return typeof input === "object" && input !== null && "path" in input && typeof input.path === "string" && input.path
    ? input.path
    : undefined;
}

export function toolResultStatus(part: ToolUIPart | DynamicToolUIPart) {
  const output = part.state === "output-available" ? part.output : undefined;
  return output && typeof output === "object" && "status" in output && typeof output.status === "string"
    ? output.status
    : undefined;
}

const fileMutationTools = ["write_file", "replace_text", "delete_file"] as const;
type FileMutationTool = (typeof fileMutationTools)[number];
const refusalReasons = [
  "invalidPath",
  "tooLarge",
  "missingFile",
  "missingText",
  "ambiguousText",
  "emptySearch",
  "directory",
] as const;
export type FileMutationRefusal = (typeof refusalReasons)[number];
export type FileMutationOutcome =
  { status: "changed" | "unchanged" | "unknown" } | { status: "not_modified"; reason?: FileMutationRefusal };

export function isFileMutationTool(name: string): name is FileMutationTool {
  return fileMutationTools.some((tool) => tool === name);
}

// Only the compatibility path knows about the old Worker's English results.
const legacySuccess: Record<FileMutationTool, RegExp> = {
  write_file: /^Wrote [\w./-]+ \(\d+ lines\)\.$/,
  replace_text: /^Replaced \d+ occurrences? in [\w./-]+\.$/,
  delete_file: /^Deleted [\w./-]+(?: and everything in it)?\.$/,
};

export function fileMutationOutcome(part: ToolUIPart | DynamicToolUIPart): FileMutationOutcome | undefined {
  const name = getToolName(part);
  if (!isFileMutationTool(name) || part.state !== "output-available") return;
  const { output } = part;
  if (typeof output === "string") {
    if (legacySuccess[name].test(output)) return { status: "changed" };
    if (output.startsWith("That text isn't in ")) return { status: "not_modified", reason: "missingText" };
    if (output.startsWith("That text appears ")) return { status: "not_modified", reason: "ambiguousText" };
    if (output.startsWith("No file at ")) return { status: "not_modified", reason: "missingFile" };
    if (output.startsWith("find cannot be empty")) return { status: "not_modified", reason: "emptySearch" };
    if (/byte (?:write )?limit/.test(output)) return { status: "not_modified", reason: "tooLarge" };
    if (/path cannot be empty|isn't a usable path|outside the game directory|game directory itself/.test(output)) {
      return { status: "not_modified", reason: "invalidPath" };
    }
  }
  const status = toolResultStatus(part);
  if (status === "changed" || status === "unchanged") return { status };
  if (status === "not_modified") {
    const reason =
      output && typeof output === "object" && "reason" in output
        ? refusalReasons.find((value) => value === output.reason)
        : undefined;
    return { status, reason };
  }
  return { status: "unknown" };
}

export function fileReadSucceeded(part: ToolUIPart | DynamicToolUIPart) {
  const name = getToolName(part);
  if ((name !== "read_file" && name !== "list_files") || part.state !== "output-available") return false;
  if (toolResultStatus(part) === "read") return true;
  const { output } = part;
  return (
    typeof output === "string" &&
    !(
      /^(?:No (?:file|directory) at |That is the game directory|path cannot be empty|The game directory is empty)/.test(
        output,
      ) ||
      /^(?:".*" (?:isn't a usable path|is outside the game directory)|[\w./-]+ (?:is a directory|has no files in it|is \d+ bytes, over the ))/.test(
        output,
      )
    )
  );
}

/** The browser renders text, file activity and questions. The agent reads full history from Neon. */
export function displayChatMessages(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.flatMap((part, index): UIMessage["parts"] => {
      if (part.type === "text" && isReferenceContext(part.text, index)) return [];
      if (part.type === "text") return [{ type: "text", text: part.text, state: part.state }];
      if (!isToolUIPart(part)) return [];
      const name = getToolName(part);
      if (name === ASK_PLAYER) return [part];

      const path = toolCallPath(part.input);
      const summary = {
        ...part,
        input: path === undefined ? null : { path },
        rawInput: undefined,
        callProviderMetadata: undefined,
        resultProviderMetadata: undefined,
        toolMetadata: undefined,
      };
      const status =
        name === "read_file" || name === "list_files"
          ? fileReadSucceeded(part)
            ? "read"
            : "unavailable"
          : toolResultStatus(part);
      return [
        summary.state === "output-available"
          ? { ...summary, output: fileMutationOutcome(part) ?? (status ? { status } : null) }
          : summary,
      ];
    }),
  }));
}

export function gamePreviewActivity(messages: UIMessage[]) {
  let firstFileRead: string | undefined;
  let edit: { toolCallId: string; messageId: string } | undefined;
  for (const { id, parts } of messages) {
    for (const part of parts) {
      if (!isToolUIPart(part) || part.state !== "output-available") continue;
      const name = getToolName(part);
      if (
        fileMutationOutcome(part)?.status === "changed" ||
        ((name === "create_blender_asset" || name === "optimize_blender_asset") && toolResultStatus(part) === "ready")
      ) {
        edit = { toolCallId: part.toolCallId, messageId: id };
      }
      if (!firstFileRead && fileReadSucceeded(part)) firstFileRead = part.toolCallId;
    }
  }
  return { edit, firstFileRead };
}

export function gamePreviewRevision(messages: UIMessage[]) {
  const { edit, firstFileRead } = gamePreviewActivity(messages);
  return edit?.toolCallId ?? firstFileRead;
}

const turnOutcome = z.enum(["idle", "stopped", "turnFailed", "turnLimited"]);
export type TurnOutcome = z.infer<typeof turnOutcome>;
const turnMetadata = z.looseObject({ gameboxTurnOutcome: turnOutcome.optional() });

export function recordChatOutcome(messages: UIMessage[], outcome?: TurnOutcome) {
  const last = messages.at(-1);
  if (!last) return messages;

  const metadata = turnMetadata.safeParse(last.metadata).data;
  if (!outcome && !metadata?.gameboxTurnOutcome) return messages;

  return messages.with(-1, {
    ...last,
    metadata: { ...metadata, gameboxTurnOutcome: outcome },
  });
}

export function savedChatOutcome(messages: UIMessage[]) {
  return turnMetadata.safeParse(messages.at(-1)?.metadata).data?.gameboxTurnOutcome;
}

const toolAnswer = z
  .object({
    toolCallId: z.string(),
    state: z.literal("output-available"),
    output: askPlayerAnswerSchema,
  })
  .and(
    z.discriminatedUnion("type", [
      z.object({ type: z.literal("tool-ask_player") }),
      z.object({ type: z.literal("dynamic-tool"), toolName: z.literal(ASK_PLAYER) }),
    ]),
  );

type ChatMessage = { id: string; role: UIMessage["role"]; parts: readonly unknown[] };

function lastAnswer(message: ChatMessage) {
  for (const value of message.parts.toReversed()) {
    const answer = toolAnswer.safeParse(value).data;
    if (answer) return answer;
  }
}

export function chatDeliveryId(message: ChatMessage | undefined) {
  if (message?.role === "user") return `message-${message.id}`;
  if (message?.role !== "assistant") return;

  const answer = lastAnswer(message);
  return answer && `answer-${answer.toolCallId}`;
}

export function pendingChatDeliveryId(messages: UIMessage[]) {
  const last = messages.at(-1);
  if (last?.role === "user") return chatDeliveryId(last);

  // onTurnStart saves the submitted answer before the generated continuation.
  const answer = toolAnswer.safeParse(last?.parts.at(-1)).data;
  return answer && `answer-${answer.toolCallId}`;
}

export function hasChatDelivery(messages: UIMessage[], id: string | undefined) {
  if (!id) return false;
  return messages.some((message) => {
    if (message.role === "user") return chatDeliveryId(message) === id;
    return (
      message.role === "assistant" &&
      message.parts.some(
        (part) =>
          isToolUIPart(part) &&
          getToolName(part) === ASK_PLAYER &&
          part.state === "output-available" &&
          `answer-${part.toolCallId}` === id,
      )
    );
  });
}

const userMessage = z.object({
  id: z.string(),
  role: z.literal("user"),
  parts: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  metadata: z.unknown().transform(readGameChatOptions).optional(),
});

const inputMessage = z
  .object({
    kind: z.literal("message"),
    payload: z.object({
      trigger: z.literal("submit-message"),
      message: z.discriminatedUnion("role", [
        userMessage,
        z.object({ id: z.string(), role: z.literal("assistant"), parts: z.array(z.unknown()) }),
      ]),
    }),
  })
  .transform(({ payload }) => payload.message);

export function readChatInput(data: unknown) {
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return;
    }
  }
  return inputMessage.safeParse(data).data;
}

export function applyChatInput(messages: UIMessage[], input: ChatMessage): UIMessage[] {
  if (input.role === "user") {
    if (messages.some(({ id }) => id === input.id)) return messages;
    const parsed = userMessage.safeParse(input).data;
    return parsed ? [...messages, parsed] : messages;
  }

  const answer = lastAnswer(input);
  if (!answer) return messages;

  return messages.map((message) => {
    if (message.id !== input.id || message.role !== "assistant") return message;

    return {
      ...message,
      parts: message.parts.map((part) =>
        isToolUIPart(part) &&
        getToolName(part) === ASK_PLAYER &&
        part.state === "input-available" &&
        part.toolCallId === answer.toolCallId
          ? { ...part, state: answer.state, output: answer.output }
          : part,
      ),
    };
  });
}

// The SDK replays a continuation from its start chunk with only the new parts.
// Keep the saved question and answer under the same assistant message id.
export function restoreAssistantParts(messages: UIMessage[], saved: UIMessage | undefined) {
  if (!saved || saved.role !== "assistant") return messages;
  const answer = lastAnswer(saved);
  if (!answer) return messages;

  const index = messages.findLastIndex(({ id }) => id === saved.id);
  const message = messages[index];
  if (!message || message.parts.some((part) => isToolUIPart(part) && part.toolCallId === answer.toolCallId)) {
    return messages;
  }
  return messages.with(index, { ...message, parts: [...saved.parts, ...message.parts] });
}
