import "server-only";

import { auth } from "@clerk/nextjs/server";
import { and, desc, eq } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/pg-core";
import { z } from "zod";

import { db, games } from "@/libs/db";

/**
 * Games belonging to the caller's active organization, newest first.
 */
export async function listGames() {
  const { orgId } = await auth();

  // Every game is owned by an org, so without an active one there is nothing
  // this caller is allowed to see.
  if (!orgId) {
    return [];
  }

  return db
    .select({ id: games.id, title: games.title })
    .from(games)
    .where(eq(games.orgId, orgId))
    .orderBy(desc(games.createdAt));
}

// Postgres rejects a malformed uuid with an error rather than an empty result,
// so bad ids from the URL are filtered out before they reach the query.
const gameId = z.guid();

/**
 * The requested fields of a game belonging to the caller's active organization.
 */
export async function getGame<Fields extends SelectedFields>(id: string, fields: Fields) {
  const { userId, orgId } = await auth();

  if (!userId || !orgId || !gameId.safeParse(id).success) {
    return undefined;
  }

  const query = db.select(fields).from(games);
  query.where(and(eq(games.id, id), eq(games.orgId, orgId)));
  const [game] = await query.execute();
  return game;
}
