"use server";

import { randomUUID } from "node:crypto";

import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { gameWriteLease } from "@/libs/daytona/game-versions";
import { deleteGameSandboxes, discardUnlinkedSandbox, getGameSandbox, seedGameSandbox } from "@/libs/daytona/utils";
import { db, games } from "@/libs/db";
import { GameAssetError, readGameAsset, saveGameAsset } from "@/libs/games/assets";
import { authorizeGame } from "@/libs/games/authorize";
import { type GameChatOptions, readGameChatOptions } from "@/libs/games/chat-options";
import { endGameChatSession } from "@/libs/games/chat-session";
import { generateMessageId } from "@/libs/games/messages";
import { getGameModelId } from "@/libs/games/models";
import { findProjectInOrganization } from "@/libs/games/queries";
import { collectConversationContext } from "@/libs/games/reference-context";
import { truncateTitle } from "@/libs/games/title";
import { describeError, elapsed } from "@/libs/observability";

/**
 * Creates a game from the composer prompt, scopes it to the caller's active
 * organization, and returns its ID to the composer.
 *
 * The prompt is stored as the thread's opening message so it survives the
 * navigation without riding along in the URL; `ChatThread` asks for the reply
 * once the game page mounts.
 *
 * Server Actions are reachable by direct POST, so the org is resolved from the
 * session here rather than trusted from the caller.
 */
export async function createGame(
  prompt: string,
  mode = "auto",
  attachment?: FormData,
  options?: { projectId?: string; references?: GameChatOptions["gameboxReferences"] },
) {
  const startedAt = performance.now();
  const { userId, orgId } = await auth();

  if (!orgId || !userId) {
    // Reachable by direct POST, per the note above, so this is as much a
    // security signal as a bug report: a caller with no active org asking for
    // a game is either a broken client or someone probing the action.
    Sentry.logger.warn("Rejected createGame with no active organization", {
      "user.id": userId ?? "anonymous",
      "app.action": "createGame",
    });

    return "organizationRequired" as const;
  }

  // Tags, not scope attributes: attributes reach spans and events but not logs,
  // and these are here for the *events* — so that a throw further down (the
  // insert, the redirect) arrives in Sentry already saying whose create it was.
  // The logs below carry the same identity explicitly.
  //
  // Per-request, not global: the isolation scope is unique to this action call,
  // so these can't bleed into another user's concurrent request.
  Sentry.getIsolationScope().setTags({
    "app.action": "createGame",
    "user.id": userId ?? "unknown",
    "organization.id": orgId,
  });

  const trimmedPrompt = typeof prompt === "string" ? prompt.trim() : "";

  if (!trimmedPrompt) {
    return "createFailed" as const;
  }

  const id = randomUUID();
  const sentAt = new Date().toISOString();
  const { gameboxMode } = readGameChatOptions({ gameboxMode: mode }) ?? {};
  const project = options?.projectId ? await findProjectInOrganization(options.projectId, orgId) : undefined;
  if (options?.projectId && !project) return "projectUnavailable" as const;
  const references = options?.references;
  let context: string | undefined;
  try {
    if (references !== undefined) context = await collectConversationContext(orgId, references);
  } catch {
    return "referenceUnavailable" as const;
  }
  if (attachment !== undefined && !(attachment instanceof FormData)) return "invalidAsset" as const;
  const file = attachment?.get("asset");
  if (attachment && !(file instanceof File)) return "invalidAsset" as const;
  let gameboxAsset: string | undefined;
  let gameSandbox: Awaited<ReturnType<typeof seedGameSandbox>> | undefined;
  if (file instanceof File) {
    try {
      const asset = await readGameAsset(file);
      const sandbox = await seedGameSandbox(id);
      try {
        await saveGameAsset(sandbox, asset);
      } catch (error) {
        await discardUnlinkedSandbox(sandbox);
        throw error;
      }
      gameSandbox = sandbox;
      gameboxAsset = asset.path;
    } catch (error) {
      if (error instanceof GameAssetError) return error.reason;
      Sentry.captureException(error);
      return "assetUploadFailed" as const;
    }
  }

  try {
    await db.insert(games).values({
      id,
      orgId,
      projectId: project?.id,
      sandboxId: gameSandbox?.id,
      title: truncateTitle(trimmedPrompt.replace(/\s+/g, " ")),
      messages: [
        {
          id: generateMessageId(),
          role: "user",
          parts: [
            { type: "text", text: trimmedPrompt },
            ...(context ? [{ type: "text" as const, text: context }] : []),
          ],
          metadata: { gameboxMode, gameboxAsset, gameboxSentAt: sentAt, gameboxReferences: references },
        },
      ],
    });
  } catch (error) {
    // Keep a seeded sandbox if the insert committed before the connection failed.
    if (gameSandbox) {
      const [saved] = await db.select({ sandboxId: games.sandboxId }).from(games).where(eq(games.id, id)).limit(1);
      if (saved?.sandboxId !== gameSandbox.id) await discardUnlinkedSandbox(gameSandbox);
    }
    throw error;
  }

  // The funnel's first step, and the one every other signal here hangs off. The
  // prompt itself is not logged — only its length: prompts are kept out of
  // Sentry deliberately (see `httpBodies: []` in the SDK configs), and the
  // length is what answers the question a log can answer anyway, which is
  // whether people are typing a sentence or a design document.
  Sentry.logger.info(Sentry.logger.fmt`Created game ${id}`, {
    "app.action": "createGame",
    "game.id": id,
    "user.id": userId ?? "unknown",
    "organization.id": orgId,
    "prompt.length": trimmedPrompt.length,
    "game.model": getGameModelId(),
    duration_ms: elapsed(startedAt),
  });

  // Refresh the shared workspace layout so the sidebar includes the new game.
  refresh();

  return { id };
}

export async function uploadGameAsset(gameId: string, form: FormData) {
  await authorizeGame(gameId, "uploadGameAsset", { id: games.id });
  if (!(form instanceof FormData)) return { error: "invalidAsset" } as const;
  const file = form.get("asset");
  if (!(file instanceof File)) return { error: "invalidAsset" } as const;

  try {
    const asset = await readGameAsset(file);
    const { sandbox } = await getGameSandbox(gameId);
    const lease = gameWriteLease(sandbox);
    if (!(await lease.claim())) return { error: "assetUploadFailed" } as const;
    try {
      await saveGameAsset(sandbox, asset);
    } finally {
      await lease.release();
    }
    return { path: asset.path } as const;
  } catch (error) {
    if (error instanceof GameAssetError) return { error: error.reason } as const;
    Sentry.captureException(error);
    return { error: "assetUploadFailed" } as const;
  }
}

/**
 * Renames a game.
 *
 * The title is the game's only editable field, and the initial length cap
 * also applies here — the sidebar and the game header both render
 * it in one line, and neither is a place to discover that a title was pasted
 * from a document.
 *
 * A blank or unchanged title is a no-op rather than an error: the dialog will
 * not submit one, so reaching this is either a direct POST or a double submit,
 * and neither wants a failure it can act on.
 */
export async function renameGame(gameId: string, title: string) {
  const { game, orgId } = await authorizeGame(gameId, "renameGame", { title: games.title });

  const trimmed = typeof title === "string" ? truncateTitle(title.trim()) : "";

  if (!trimmed || trimmed === game.title) {
    return;
  }

  // Scoped to the org as well as the id, even though `authorizeGame` has
  // already proved ownership: it costs an indexed comparison and makes the
  // statement safe to read on its own.
  await db
    .update(games)
    .set({ title: trimmed })
    .where(and(eq(games.id, gameId), eq(games.orgId, orgId)));

  // The title itself is not logged, for the same reason prompts are not:
  // it is the player's words. The length is what a log would want anyway —
  // whether people are naming games or writing sentences in the box.
  Sentry.logger.info(Sentry.logger.fmt`Renamed game ${gameId}`, {
    "app.action": "renameGame",
    "game.id": gameId,
    "organization.id": orgId,
    "title.length": trimmed.length,
  });

  // The header on the game page and the sidebar's list are both server-rendered
  // from the row, so this is what puts the new name on screen.
  refresh();
}

/**
 * Deletes a game, everything Daytona is holding for it, and its chat session,
 * then returns to the home page.
 *
 * The order is the whole of this function, and it is chosen so that no step can
 * leave a sandbox running that nothing will ever come back for:
 *
 *  1. End the chat session, so no turn is mid-flight when the row goes and
 *     none can start after it.
 *  2. Delete the sandboxes. This is the step allowed to fail the whole action:
 *     it throws, the row survives, and the player can try again — a game they
 *     can still see is the only handle a retry has.
 *  3. Delete the row. From here on nothing can make another sandbox for this
 *     game: `getGameSandbox` reads the row first and throws without one.
 *  4. Sweep once more. A tool that read the row just before step 3 could have
 *     created a sandbox after step 2 looked; the sweep is by label, so it finds
 *     that one too. Failing here is only logged — the game is already gone, so
 *     there is nothing left for the player to retry.
 *
 * `returnHome` is the caller saying whether the page it is on belongs to the
 * game it just deleted. The menu is in the sidebar as well as the game header,
 * so a delete is as likely to be aimed at a game nobody is looking at — and
 * moving that person to the home page would be a navigation they did not ask
 * for. The destination is fixed here, so a caller only chooses between leaving
 * and staying.
 */
export async function deleteGame(gameId: string, returnHome: boolean) {
  const startedAt = performance.now();
  const { game, userId, orgId } = await authorizeGame(gameId, "deleteGame", { sandboxId: games.sandboxId });

  await endGameChatSession(gameId);

  const sandboxes = await deleteGameSandboxes(gameId, game.sandboxId);

  await db.delete(games).where(and(eq(games.id, gameId), eq(games.orgId, orgId)));

  try {
    await deleteGameSandboxes(gameId);
  } catch (error) {
    // Deliberately not rethrown, per the note above. The label search in
    // `deleteGameSandboxes` is what an operator would run by hand to clean this
    // up, and it has already logged the id of every sandbox that would not go.
    Sentry.logger.error(Sentry.logger.fmt`Could not sweep sandboxes after deleting game ${gameId}`, {
      "app.action": "deleteGame",
      "game.id": gameId,
      "organization.id": orgId,
      ...describeError(error),
    });
  }

  // The end of the funnel that starts with the create log above, and the only
  // record that this game existed once the row is gone — which is why it
  // carries the sandbox count rather than leaving that to the Daytona log.
  Sentry.logger.info(Sentry.logger.fmt`Deleted game ${gameId}`, {
    "app.action": "deleteGame",
    "game.id": gameId,
    "user.id": userId,
    "organization.id": orgId,
    "sandbox.deleted": sandboxes,
    duration_ms: elapsed(startedAt),
  });

  // The sidebar lists this game on every page of the app, so wherever the
  // delete came from, what is on screen now is stale.
  refresh();

  // And when what is on screen is the deleted game's own page, the refresh
  // above is what would turn it into a 404 — so leaving is not a courtesy here
  // but the rest of the delete.
  //
  // `redirect` throws, so nothing may follow it here.
  if (returnHome) {
    redirect("/");
  }
}
