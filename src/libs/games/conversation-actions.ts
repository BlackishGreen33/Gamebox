"use server";

import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { db, games, gameShares } from "@/libs/db";
import { authorizeGame } from "@/libs/games/authorize";
import { conversationThrough, conversationTranscript, forkConversation } from "@/libs/games/conversation";
import { type ConversationReference, conversationReference } from "@/libs/games/conversation-reference";
import { collectConversationContext } from "@/libs/games/reference-context";
import { truncateTitle } from "@/libs/games/title";

export async function resolveConversationReference(input: ConversationReference) {
  const reference = conversationReference.parse(input);
  const { game } = await authorizeGame(reference.gameId, "referenceConversation", {
    title: games.title,
    ...(reference.messageId && { messages: games.messages }),
  });
  if (reference.messageId && (!game.messages || !conversationThrough(game.messages, reference.messageId))) {
    throw new Error("Message not found");
  }
  return game.title;
}

export async function prepareConversationContext(id: string, input: ConversationReference[]) {
  const { orgId } = await authorizeGame(id, "prepareConversationContext", { id: games.id });
  return collectConversationContext(orgId, input);
}

export async function forkGame(input: ConversationReference, title: string) {
  const reference = conversationReference.parse(input);
  const branchTitle = truncateTitle(z.string().trim().min(1).parse(title));

  const { game, orgId } = await authorizeGame(reference.gameId, "forkGame", {
    messages: games.messages,
    projectId: games.projectId,
  });
  const prefix = conversationThrough(game.messages, reference.messageId);
  if (!prefix) throw new Error("Message not found");

  const id = randomUUID();
  await db.insert(games).values({
    id,
    orgId,
    title: branchTitle,
    projectId: game.projectId,
    forkedFromId: reference.gameId,
    messages: forkConversation(prefix),
  });
  refresh();
  return id;
}

export async function getConversationShare(id: string) {
  const share = db.select({ id: gameShares.id }).from(gameShares).where(eq(gameShares.gameId, id));
  const { game } = await authorizeGame(id, "getConversationShare", {
    shareId: sql<string | null>`(${share})`.as("share_id"),
  });
  return game.shareId;
}

export async function shareConversation(id: string) {
  const { game } = await authorizeGame(id, "shareConversation", { title: games.title, messages: games.messages });
  const transcript = conversationTranscript(game.messages);
  if (!transcript.length) throw new Error("Conversation is empty");

  const [share] = await db
    .insert(gameShares)
    .values({ gameId: id, title: game.title, transcript })
    .onConflictDoUpdate({ target: gameShares.gameId, set: { gameId: id } })
    .returning({ id: gameShares.id });
  return share.id;
}

export async function revokeConversationShare(id: string) {
  await authorizeGame(id, "revokeConversationShare", { id: games.id });
  await db.delete(gameShares).where(eq(gameShares.gameId, id));
}
