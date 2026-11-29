"use server";

import { auth } from "@clerk/nextjs/server";
import { and, eq, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { db, gamePreferences, gameProjectPins, gameProjects, games } from "@/libs/db";
import { authorizeGame } from "@/libs/games/authorize";
import { findProjectInOrganization } from "@/libs/games/queries";
import { TITLE_MAX_LENGTH } from "@/libs/games/title";

const gameChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin"), value: z.boolean() }),
  z.object({ kind: z.literal("unread"), value: z.boolean() }),
  z.object({ kind: z.literal("archive"), value: z.boolean() }),
  z.object({ kind: z.literal("project"), value: z.guid().nullable() }),
]);

export async function organizeGame(id: string, change: z.infer<typeof gameChange>) {
  const next = gameChange.parse(change);
  const { userId, orgId } = await authorizeGame(id, "organizeGame", { id: games.id });
  const gameScope = and(eq(games.id, id), eq(games.orgId, orgId));

  switch (next.kind) {
    case "pin":
    case "unread": {
      const values = next.kind === "pin" ? { pinned: next.value } : { unread: next.value };
      await db
        .insert(gamePreferences)
        .values({ userId, gameId: id, ...values })
        .onConflictDoUpdate({
          target: [gamePreferences.gameId, gamePreferences.userId],
          set: values,
        });
      break;
    }
    case "archive":
      await db
        .update(games)
        .set({ archivedAt: next.value ? new Date() : null })
        .where(gameScope);
      break;
    case "project":
      if (next.value && !(await findProjectInOrganization(next.value, orgId))) {
        throw new Error("Project not found");
      }
      await db.update(games).set({ projectId: next.value }).where(gameScope);
      break;
  }

  refresh();
}

const projectName = z.string().trim().min(1).max(TITLE_MAX_LENGTH);
const projectChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), title: projectName }),
  z.object({ kind: z.literal("rename"), id: z.guid(), title: projectName }),
  z.object({ kind: z.literal("pin"), id: z.guid(), value: z.boolean() }),
  z.object({ kind: z.literal("archive"), id: z.guid() }),
  z.object({ kind: z.literal("remove"), id: z.guid() }),
]);

export async function organizeProject(change: z.infer<typeof projectChange>) {
  const { userId, orgId } = await auth();
  if (!userId || !orgId) throw new Error("Unauthorized");
  const next = projectChange.parse(change);

  if (next.kind === "create") {
    await db.insert(gameProjects).values({ orgId, title: next.title });
    refresh();
    return;
  }

  if (!(await findProjectInOrganization(next.id, orgId))) throw new Error("Project not found");
  const scope = and(eq(gameProjects.id, next.id), eq(gameProjects.orgId, orgId));
  switch (next.kind) {
    case "rename":
      await db.update(gameProjects).set({ title: next.title }).where(scope);
      break;
    case "pin": {
      const pin = { projectId: next.id, userId };
      if (next.value) {
        await db.insert(gameProjectPins).values(pin).onConflictDoNothing();
      } else {
        await db
          .delete(gameProjectPins)
          .where(and(eq(gameProjectPins.projectId, next.id), eq(gameProjectPins.userId, userId)));
      }
      break;
    }
    case "archive":
      await db
        .update(games)
        .set({ archivedAt: new Date() })
        .where(and(eq(games.orgId, orgId), eq(games.projectId, next.id), isNull(games.archivedAt)));
      break;
    case "remove":
      await db.delete(gameProjects).where(scope);
      break;
  }
  refresh();
}
