import type { Sandbox } from "@daytona/sdk/v0";
import { and, eq, isNull } from "drizzle-orm";

import { getDaytona } from "@/libs/daytona/client";
// Imported straight from `./client` rather than `@/libs/db`, like the chat
// store: this module runs inside the Trigger.dev worker, where the
// `server-only` marker on the `@/libs/db` entry would throw.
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

export async function getRunningSandbox(sandboxId: string) {
  const sandbox = await getDaytona().get(sandboxId);
  const wasStopped = sandbox.state !== "started";
  if (wasStopped) await sandbox.start();
  return { sandbox, wasStopped };
}

// The port shared by the game's static server and its preview link.
export const PREVIEW_PORT = 3000;

// Daytona signs preview urls for 60 seconds by default, which would expire
// under a preview left open in a tab. An hour is their recommendation.
const PREVIEW_URL_TTL_SECONDS = 3600;

// Where the server's own output goes, so a failed start has something to
// report beyond "it isn't answering".
const SERVER_LOG = "/tmp/game-server.log";

// Roughly ten seconds of grace, spent inside the sandbox rather than in
// round-trips from here.
const START_RETRIES = 10;

/** Returns a signed preview URL once the game's static server is answering. */
export async function getGamePreviewUrl({ sandbox, wasStopped }: Awaited<ReturnType<typeof getRunningSandbox>>) {
  const startedAt = performance.now();

  const [health, signed] = await Promise.allSettled([
    ensureGameServer(sandbox),
    sandbox.getSignedPreviewUrl(PREVIEW_PORT, PREVIEW_URL_TTL_SECONDS),
  ]);
  if (health.status === "rejected") throw health.reason;

  logger.info(logger.fmt`Game server ready in sandbox ${sandbox.id}`, {
    "sandbox.id": sandbox.id,
    "sandbox.was_stopped": wasStopped,
    "server.reused": health.value,
    duration_ms: elapsed(startedAt),
  });

  if (signed.status === "fulfilled") return signed.value.url;
  if (health.value) throw signed.reason;

  // Retry after the port is listening if the early request could not sign it.
  return (await sandbox.getSignedPreviewUrl(PREVIEW_PORT, PREVIEW_URL_TTL_SECONDS)).url;
}

async function ensureGameServer(sandbox: Sandbox): Promise<boolean> {
  const check = "curl -fsS -o /dev/null --max-time 2";
  const endpoint = `http://localhost:${PREVIEW_PORT}/__gamebox_preview_health`;
  const { exitCode, result } = await sandbox.process.executeCommand(`
    if ${check} ${endpoint} 2>/dev/null; then
      printf 'reused'
      exit 0
    fi

    # Older sandboxes ran the stdlib server with this exact command.
    pkill -f '^python3 -m http.server ${PREVIEW_PORT} --directory ${GAME_DIR}$' || true
    nohup python3 -c '
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Preview(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def send_head(self):
        del self.headers["If-Modified-Since"]
        if self.path == "/__gamebox_preview_health":
            self.send_response(200)
            self.end_headers()
            return None
        return super().send_head()
ThreadingHTTPServer(("0.0.0.0", ${PREVIEW_PORT}), partial(Preview, directory="${GAME_DIR}")).serve_forever()
' </dev/null >> ${SERVER_LOG} 2>&1 &
    sleep 0.1
    if ! ${check} --retry ${START_RETRIES} --retry-connrefused --retry-delay 1 ${endpoint}; then
      cat ${SERVER_LOG}
      exit 1
    fi
  `);
  if (exitCode === 0) return result.trim() === "reused";

  const output = result.trim() || "no output";
  logger.error(logger.fmt`Game server failed to start in sandbox ${sandbox.id}`, {
    "sandbox.id": sandbox.id,
    "server.log": output,
  });
  throw new Error(`Game server failed to start in sandbox ${sandbox.id}: ${output}`);
}
