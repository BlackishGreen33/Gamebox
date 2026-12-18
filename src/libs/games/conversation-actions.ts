"use server";

import { refresh } from "next/cache";

import type { ConversationReference } from "@/libs/games/conversation-reference";
import { collectConversationContext, requestConversation } from "@/libs/games/reference-context";

export async function resolveConversationReference(reference: ConversationReference) {
  const { title } = await requestConversation<{ title: string }>({ action: "resolve", reference });
  return title;
}

export async function prepareConversationContext(gameId: string, references: ConversationReference[]) {
  return collectConversationContext(references, gameId);
}

export async function forkGame(reference: ConversationReference, title: string) {
  const { id } = await requestConversation<{ id: string }>({ action: "fork", reference, title });
  refresh();
  return id;
}

export async function getConversationShare(gameId: string) {
  const { id } = await requestConversation<{ id: string | null }>({ action: "getShare", gameId });
  return id;
}

export async function shareConversation(gameId: string) {
  const { id } = await requestConversation<{ id: string }>({ action: "share", gameId });
  return id;
}

export async function revokeConversationShare(gameId: string) {
  await requestConversation({ action: "revokeShare", gameId });
}
