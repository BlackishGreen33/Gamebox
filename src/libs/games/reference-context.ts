import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { db, games } from "@/libs/db";
import { conversationThrough, conversationTranscript } from "@/libs/games/conversation";
import {
  conversationReference,
  MAX_CONVERSATION_REFERENCES,
  REFERENCE_CONTEXT_PREFIX,
} from "@/libs/games/conversation-reference";

const references = z.array(conversationReference).max(MAX_CONVERSATION_REFERENCES);
const MAX_CONTEXT_CHARACTERS_PER_REFERENCE = 6000;

export async function collectConversationContext(orgId: string, input: unknown) {
  const selected = references.parse(input);
  if (!selected.length) return;

  const ids = [...new Set(selected.map(({ gameId }) => gameId))];
  const sources = await db
    .select({ id: games.id, title: games.title, messages: games.messages })
    .from(games)
    .where(and(eq(games.orgId, orgId), inArray(games.id, ids)));
  const context = selected.map(({ gameId, messageId }) => {
    const source = sources.find(({ id }) => id === gameId);
    if (!source) throw new Error("Conversation reference unavailable");
    const history = conversationThrough(source.messages, messageId);
    if (!history) throw new Error("Conversation reference unavailable");
    const transcript = conversationTranscript(history)
      .map(({ role, text }) => `${role}: ${text}`)
      .join("\n\n");
    return {
      title: source.title,
      truncated: transcript.length > MAX_CONTEXT_CHARACTERS_PER_REFERENCE,
      transcript: transcript.slice(-MAX_CONTEXT_CHARACTERS_PER_REFERENCE),
    };
  });
  return REFERENCE_CONTEXT_PREFIX + JSON.stringify(context);
}
