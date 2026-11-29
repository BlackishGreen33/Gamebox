import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { z } from "zod";

import { ASK_PLAYER, recordChatOutcome } from "@/libs/games/chat-delivery";
import { readGameChatOptions } from "@/libs/games/chat-options";
import { isReferenceContext } from "@/libs/games/conversation-reference";

const question = z.object({ question: z.string() });
const answer = z.object({ label: z.string() });

export type ConversationLine = { role: "user" | "assistant"; text: string };

export function messageText(message: UIMessage) {
  return message.parts
    .flatMap((part, index) => (part.type === "text" && !isReferenceContext(part.text, index) ? [part.text] : []))
    .join("\n\n");
}

function conversationLine(message: UIMessage): ConversationLine | undefined {
  if (message.role === "system") return;
  const sections = message.parts.flatMap((part, index) => {
    if (part.type === "text") return part.text.trim() && !isReferenceContext(part.text, index) ? [part.text] : [];
    if (!isToolUIPart(part) || getToolName(part) !== ASK_PLAYER) return [];
    const prompt = question.safeParse(part.input).data?.question;
    if (!prompt) return [];
    const choice = part.state === "output-available" ? answer.safeParse(part.output).data?.label : undefined;
    return [choice ? `> ${prompt}\n>\n> ${choice}` : `> ${prompt}`];
  });
  if (sections.length) return { role: message.role, text: sections.join("\n\n") };
}

export function conversationTranscript(messages: UIMessage[]): ConversationLine[] {
  return messages.flatMap((message) => conversationLine(message) ?? []);
}

export function conversationThrough(messages: UIMessage[], messageId: string | undefined) {
  if (!messageId) return messages;
  const end = messages.findIndex(({ id }) => id === messageId);
  return end === -1 ? undefined : messages.slice(0, end + 1);
}

export function forkConversation(messages: UIMessage[]): UIMessage[] {
  return recordChatOutcome(
    messages.flatMap((message): UIMessage[] => {
      const line = conversationLine(message);
      if (!line) return [];
      const options = readGameChatOptions(message.metadata);
      return [
        {
          id: message.id,
          role: line.role,
          parts: [
            { type: "text", text: line.text },
            ...message.parts.filter((part, index) => part.type === "text" && isReferenceContext(part.text, index)),
          ],
          metadata: options && { ...options, gameboxAsset: undefined },
        },
      ];
    }),
    "idle",
  );
}
