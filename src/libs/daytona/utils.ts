import type { Sandbox } from "@daytona/sdk/v0";
import { and, eq, isNull } from "drizzle-orm";

import { getDaytona } from "@/libs/daytona/client";
import { db, games } from "@/libs/db/client";
import { readRuntimeFiles } from "@/libs/games/seed";
import { describeError, elapsed, logger } from "@/libs/observability";

// Where the game's source lives inside the sandbox. `/home/daytona` is the
// sandbox user's home, so this is the path a dev server would be pointed at.
// Exported because the agent is told this path in `@/libs/games/instructions` —
// the prompt and the server have to be pointed at the same directory.
export const GAME_DIR = "/home/daytona/game";

/**
 * Prepares a sandbox before publishing its ID to the workspace.
 */
export async function seedGameSandbox(gameId: string): Promise<Sandbox> {
  const startedAt = performance.now();
  const { folders, files } = await readRuntimeFiles(GAME_DIR);

  const sandbox = await getDaytona().create({
    labels: { gameId },
    snapshot: process.env.DAYTONA_BLENDER_SNAPSHOT?.trim() || undefined,
  });
  try {
    await sandbox.fs.createFolder(GAME_DIR, "755");
    for (const folder of folders) {
      await sandbox.fs.createFolder(folder, "755");
    }
    await sandbox.fs.uploadFiles(files);
  } catch (error) {
    await discardUnlinkedSandbox(sandbox);
    throw error;
  }

  logger.info(logger.fmt`Created sandbox for game ${gameId}`, {
    "game.id": gameId,
    "sandbox.id": sandbox.id,
    "sandbox.seed_files": files.length,
    "sandbox.seed_folders": folders.length,
    duration_ms: elapsed(startedAt),
  });

  return sandbox;
}

export async function discardUnlinkedSandbox(sandbox: Sandbox) {
  try {
    await sandbox.delete();
  } catch (error) {
    logger.warn(logger.fmt`Could not discard unlinked sandbox ${sandbox.id}`, describeError(error));
  }
}

/**
 * The game's sandbox, created if it has none and started if it was stopped.
 *
 * Game file tools call this when they need a filesystem. The sandbox is
 * created on first use and restarted after it has been idle.
 */
export async function getGameSandbox(gameId: string): Promise<{ sandbox: Sandbox }> {
  const [game] = await db.select({ sandboxId: games.sandboxId }).from(games).where(eq(games.id, gameId)).limit(1);

  if (!game) {
    // A tool call naming a game that isn't there means the session outlived
    // its row, which no ordinary path produces — worth a line of its own
    // before the throw, since the throw only says which id was missing.
    logger.error(logger.fmt`No game ${gameId} to get a sandbox for`, {
      "game.id": gameId,
    });

    throw new Error(`No game ${gameId} to get a sandbox for`);
  }

  if (!game.sandboxId) {
    const sandbox = await seedGameSandbox(gameId);
    const [linked] = await db
      .update(games)
      .set({ sandboxId: sandbox.id })
      .where(and(eq(games.id, gameId), isNull(games.sandboxId)))
      .returning({ id: games.id });

    if (linked) return { sandbox };
    await discardUnlinkedSandbox(sandbox);
    return getGameSandbox(gameId);
  }

  const sandbox = await getDaytona().get(game.sandboxId);

  if (sandbox.state !== "started") {
    const startedAt = performance.now();

    await sandbox.start();

    // The resumed-thread case. Ordinary, but it is seconds the player waits
    // through before the agent's first tool call lands, so it is worth being
    // able to see how often it happens and what it costs.
    logger.info(logger.fmt`Restarted idle sandbox for game ${gameId}`, {
      "game.id": gameId,
      "sandbox.id": game.sandboxId,
      "sandbox.previous_state": String(sandbox.state),
      duration_ms: elapsed(startedAt),
    });
  }

  return { sandbox };
}

// The port shared by the game server and the Worker’s runtime instructions.
export const PREVIEW_PORT = 3000;
