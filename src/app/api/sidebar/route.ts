import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { handle } from "hono/vercel";

import { db, gamePreferences, gameProjectPins, games } from "@/libs/db";
import { findProjectInOrganization, getGame } from "@/libs/games/queries";
import { sidebarChange } from "@/libs/games/sidebar-change";

const sidebar = new Hono()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  })
  .patch(
    "/api/sidebar",
    validator("json", (value, c) => {
      const result = sidebarChange.safeParse(value);
      return result.success ? result.data : c.json({ error: "Invalid sidebar change" }, 400);
    }),
    async (c) => {
      const { userId, orgId } = await auth();
      if (!userId || !orgId) return c.json({ error: "Unauthorized" }, 401);

      const action = c.req.valid("json");
      if ("gameId" in action) {
        const { gameId, change } = action;
        if (!(await getGame(gameId, { id: games.id }))) return c.json({ error: "Conversation not found" }, 404);
        const gameScope = and(eq(games.id, gameId), eq(games.orgId, orgId));

        switch (change.kind) {
          case "pin":
          case "unread": {
            const values = change.kind === "pin" ? { pinned: change.value } : { unread: change.value };
            await db
              .insert(gamePreferences)
              .values({ userId, gameId, ...values })
              .onConflictDoUpdate({ target: [gamePreferences.gameId, gamePreferences.userId], set: values });
            break;
          }
          case "archive":
            await db
              .update(games)
              .set({ archivedAt: change.value ? new Date() : null })
              .where(gameScope);
            break;
          case "project":
            if (change.value && !(await findProjectInOrganization(change.value, orgId))) {
              return c.json({ error: "Project not found" }, 404);
            }
            await db.update(games).set({ projectId: change.value }).where(gameScope);
            break;
        }
      } else {
        const { id: projectId } = action;
        if (!(await findProjectInOrganization(projectId, orgId))) return c.json({ error: "Project not found" }, 404);

        if (action.kind === "archive") {
          await db
            .update(games)
            .set({ archivedAt: new Date() })
            .where(and(eq(games.orgId, orgId), eq(games.projectId, projectId), isNull(games.archivedAt)));
        } else if (action.value) {
          await db.insert(gameProjectPins).values({ projectId, userId }).onConflictDoNothing();
        } else {
          await db
            .delete(gameProjectPins)
            .where(and(eq(gameProjectPins.projectId, projectId), eq(gameProjectPins.userId, userId)));
        }
      }
      return c.body(null, 204);
    },
  );

sidebar.onError((error, c) => {
  if (error instanceof HTTPException && error.status === 400) {
    return c.json({ error: "Invalid sidebar change" }, 400);
  }
  if (!c.req.raw.signal.aborted) Sentry.captureException(error);
  return c.json({ error: "Could not save sidebar change" }, 500);
});

export const PATCH = handle(sidebar);
