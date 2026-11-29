import "server-only";

import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import type { SelectedFields } from "drizzle-orm/pg-core";

import { getGame } from "@/libs/games/queries";

/**
 * The check every action that names a game runs first.
 *
 * Server Actions are reachable by direct POST, so the game id arrives from the
 * browser and the caller's org is resolved from the session rather than trusted
 * from the request. Shared between the chat actions — which hand out tokens for
 * a game's thread — and the actions that rename or delete a game, because
 * "signed in" is not the same as "entitled to this game" for any of them.
 *
 * Returns the requested game fields along with the caller's identity.
 */
export async function authorizeGame<Fields extends SelectedFields>(gameId: string, action: string, fields: Fields) {
  const { userId, orgId } = await auth();

  // These two rejections are the app's authorization boundary, and a boundary
  // nobody can see is a boundary nobody can tell is holding. Both are warnings
  // rather than errors: a signed-out tab left open produces the first and a
  // stale bookmark the second, so neither is on its own a problem — a run of
  // them from one caller is.
  if (!userId || !orgId) {
    Sentry.logger.warn(Sentry.logger.fmt`Rejected unauthenticated ${action} for game ${gameId}`, {
      "app.action": action,
      "game.id": gameId,
      "auth.has_user": Boolean(userId),
      "auth.has_organization": Boolean(orgId),
    });

    throw new Error("Unauthorized");
  }

  // Also the ownership check — `getGame` only resolves games belonging to the
  // caller's active organization.
  const game = await getGame(gameId, fields);

  if (!game) {
    Sentry.logger.warn(Sentry.logger.fmt`Rejected ${action} for game ${gameId} the caller cannot see`, {
      "app.action": action,
      "game.id": gameId,
      "user.id": userId,
      "organization.id": orgId,
    });

    throw new Error("Not Found");
  }

  // Tags rather than scope attributes, and for events rather than logs:
  // attributes set on a scope never reach logs, and the logs in the callers
  // name the game explicitly anyway. What this buys is that a throw further
  // down — the Trigger handover, a sandbox that won't delete — arrives already
  // saying which game and caller it was.
  //
  // Per-request rather than global, so one caller's identity cannot leak into
  // a concurrent request's events.
  Sentry.getIsolationScope().setTags({
    "app.action": action,
    "game.id": gameId,
    "user.id": userId,
    "organization.id": orgId,
  });

  return { game, userId, orgId };
}
