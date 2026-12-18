import "server-only";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/pg-core";
import { z } from "zod";

import { db, gameProjects, games, gameShares } from "@/libs/db";

export async function findProjectInOrganization(id: string, orgId: string) {
  if (!uuid.safeParse(id).success) return;
  const [project] = await db
    .select({ id: gameProjects.id, title: gameProjects.title })
    .from(gameProjects)
    .where(and(eq(gameProjects.id, id), eq(gameProjects.orgId, orgId)))
    .limit(1);
  return project;
}

export async function getSharedConversation(id: string) {
  if (!uuid.safeParse(id).success) return;
  const [share] = await db
    .select({ title: gameShares.title, transcript: gameShares.transcript })
    .from(gameShares)
    .where(eq(gameShares.id, id))
    .limit(1);
  return share;
}

// Postgres rejects a malformed uuid with an error rather than an empty result,
// so bad ids from the URL are filtered out before they reach the query.
const uuid = z.guid();

/**
 * The requested fields of a game belonging to the caller's active organization.
 */
export async function getGame<Fields extends SelectedFields>(id: string, fields: Fields) {
  const { userId, orgId } = await auth();

  if (!userId || !orgId || !uuid.safeParse(id).success) {
    return undefined;
  }

  const query = db.select(fields).from(games);
  query.where(and(eq(games.id, id), eq(games.orgId, orgId)));
  const [game] = await query.execute();
  return game;
}
