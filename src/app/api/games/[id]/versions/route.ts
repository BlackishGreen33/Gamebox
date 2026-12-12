import * as Sentry from "@sentry/nextjs";

import { changeGameVersion } from "@/libs/daytona/game-versions";
import { getRunningSandbox } from "@/libs/daytona/utils";
import { games } from "@/libs/db";
import { getGame } from "@/libs/games/queries";
import { gameVersionActionSchema } from "@/libs/games/version-contract";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, { params }: RouteContext<"/api/games/[id]/versions">) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Invalid request" }, { status: 403, headers });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Invalid request" }, { status: 415, headers });
  }
  const action = gameVersionActionSchema.safeParse(await request.json().catch(() => undefined));
  if (!action.success) return Response.json({ error: "Invalid version action" }, { status: 400, headers });

  try {
    const { id } = await params;
    const game = await getGame(id, { sandboxId: games.sandboxId });
    if (!game) return Response.json({ error: "Game not found" }, { status: 404, headers });
    if (!game.sandboxId) return Response.json({ error: "unavailable" }, { status: 409, headers });

    const { sandbox } = await getRunningSandbox(game.sandboxId);
    const result = await changeGameVersion(sandbox, action.data);
    if (result.status !== "ok") return Response.json({ error: result.status }, { status: 409, headers });
    return Response.json({ versions: result.versions }, { headers });
  } catch (error) {
    Sentry.captureException(error);
    return Response.json({ error: "Game versions are unavailable" }, { status: 500, headers });
  }
}
