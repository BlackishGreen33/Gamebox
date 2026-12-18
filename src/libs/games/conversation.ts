import type { UIMessage } from "ai";

import { isReferenceContext } from "@/libs/games/conversation-reference";

export type ConversationLine = { role: "user" | "assistant"; text: string };

export function messageText(message: UIMessage) {
  return message.parts
    .flatMap((part, index) => (part.type === "text" && !isReferenceContext(part.text, index) ? [part.text] : []))
    .join("\n\n");
}
