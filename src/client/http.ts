import { hc } from "hono/client";
import { z } from "zod";

import type { ChatRecoveryRoute } from "@/app/api/games/[id]/chat/route";
import type { SidebarChange } from "@/libs/games/sidebar-change";
import { type GameVersionAction, gameVersionsSchema } from "@/libs/games/version-contract";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }), versions: gameVersionsSchema.optional() });
const previewErrorSchema = z.object({ error: z.string() });
const versionsResponseSchema = z.object({ versions: gameVersionsSchema });

export const recoverChat = hc<ChatRecoveryRoute>("").api.games[":id"].chat.$get;

export class PreviewRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requestGamePreview(gameId: string, signal: AbortSignal) {
  const response = await fetch(`/api/games/${gameId}/preview`, { signal });
  if (response.status === 409) return null;

  const body: unknown = await response.json().catch(() => undefined);
  signal.throwIfAborted();
  if (!response.ok) {
    const message = previewErrorSchema.safeParse(body).data?.error;
    throw new PreviewRequestError(response.status, message ?? "Preview is unavailable");
  }

  return previewSchema.parse(body);
}

export async function requestGameVersionChange(gameId: string, action: GameVersionAction) {
  const response = await fetch(`/api/games/${gameId}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
    signal: AbortSignal.timeout(60_000),
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new PreviewRequestError(response.status, previewErrorSchema.safeParse(body).data?.error ?? "");
  }

  return (action.action === "revoke" ? versionsResponseSchema.partial() : versionsResponseSchema).parse(body);
}

export async function persistSidebarChange(change: SidebarChange) {
  const response = await fetch("/api/sidebar", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (response.status !== 204) throw new Error("Could not save sidebar change");
}
