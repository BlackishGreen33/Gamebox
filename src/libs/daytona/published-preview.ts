import "server-only";

import { readFile } from "node:fs/promises";

import type { Sandbox } from "@daytona/sdk/v0";

import { hasPublishedGame, PUBLIC_GAME_ROOT } from "@/libs/daytona/game-versions";
import { getRunningSandbox } from "@/libs/daytona/utils";
import { logger } from "@/libs/observability";

const PUBLIC_PREVIEW_PORT = 3001;

export async function getPublishedPreview(sandboxId: string, shareId: string) {
  let sandbox: Sandbox;
  try {
    ({ sandbox } = await getRunningSandbox(sandboxId));
    if (!(await hasPublishedGame(sandbox, shareId))) return;
  } catch {
    logger.warn("Could not verify the published game");
    return;
  }

  const [server, signed] = await Promise.allSettled([
    ensurePublishedServer(sandbox),
    sandbox.getSignedPreviewUrl(PUBLIC_PREVIEW_PORT, 3600),
  ]);
  if (server.status === "rejected") {
    logger.warn("Could not start the published game server");
    return { status: "unavailable" } as const;
  }
  try {
    const { url } =
      signed.status === "fulfilled" ? signed.value : await sandbox.getSignedPreviewUrl(PUBLIC_PREVIEW_PORT, 3600);
    return { status: "ready", url: new URL(`/${shareId}/`, url).href } as const;
  } catch {
    logger.warn("Could not sign the published preview URL");
    return { status: "unavailable" } as const;
  }
}

async function ensurePublishedServer(sandbox: Sandbox) {
  const script = await readFile("src/libs/daytona/serve-public-game.py", "utf8");
  const endpoint = `http://localhost:${PUBLIC_PREVIEW_PORT}/healthz`;
  const check = "curl -fsS -o /dev/null --max-time 2";
  const result = await sandbox.process.executeCommand(`
    if ${check} ${endpoint} 2>/dev/null; then exit 0; fi
    nohup python3 - '${PUBLIC_GAME_ROOT}' ${PUBLIC_PREVIEW_PORT} > /tmp/gamebox-public-preview.log 2>&1 <<'GAMEBOX_PUBLIC_PY' &
${script}
GAMEBOX_PUBLIC_PY
    ${check} --retry 10 --retry-connrefused --retry-delay 1 ${endpoint}
  `);
  if (result.exitCode !== 0) throw new Error("Could not start the published game server");
}
