import "server-only";

import { auth } from "@clerk/nextjs/server";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/pg-core";
import { z } from "zod";

import { db, gamePreferences, gameProjectPins, gameProjects, games, gameShares } from "@/libs/db";

/**
 * Games belonging to the caller's active organization, newest first.
 */
export async function listGames() {
  const { orgId, userId } = await auth();

  // Every game is owned by an org, so without an active one there is nothing
  // this caller is allowed to see.
  if (!orgId || !userId) {
    return [];
  }

  return db
    .select({
      id: games.id,
      title: games.title,
      projectId: games.projectId,
      archived: isNotNull(games.archivedAt).mapWith(Boolean),
      pinned: gamePreferences.pinned,
      unread: gamePreferences.unread,
    })
    .from(games)
    .leftJoin(gamePreferences, and(eq(gamePreferences.gameId, games.id), eq(gamePreferences.userId, userId)))
    .where(eq(games.orgId, orgId))
    .orderBy(desc(games.createdAt))
    .then((rows) => rows.map((row) => ({ ...row, pinned: row.pinned ?? false, unread: row.unread ?? false })));
}

export type SidebarGame = Awaited<ReturnType<typeof listGames>>[number];

export async function listGameProjects() {
  const { orgId, userId } = await auth();
  if (!orgId || !userId) return [];

  return db
    .select({
      id: gameProjects.id,
      title: gameProjects.title,
      pinned: isNotNull(gameProjectPins.projectId).mapWith(Boolean),
    })
    .from(gameProjects)
    .leftJoin(gameProjectPins, and(eq(gameProjectPins.projectId, gameProjects.id), eq(gameProjectPins.userId, userId)))
    .where(eq(gameProjects.orgId, orgId))
    .orderBy(asc(gameProjects.title), asc(gameProjects.id));
}

export type SidebarProject = Awaited<ReturnType<typeof listGameProjects>>[number];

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
