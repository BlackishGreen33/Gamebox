import type { ChatSessionPersistedState } from "@trigger.dev/sdk/chat";
import type { UIMessage } from "ai";
import { z } from "zod";

import type { TurnOutcome } from "@/libs/games/chat-delivery";
import type { SidebarChange } from "@/libs/games/sidebar-change";
import { type GameVersionAction, gameVersionsSchema } from "@/libs/games/version-contract";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }), versions: gameVersionsSchema.optional() });
const previewErrorSchema = z.object({ error: z.string() });
const versionsResponseSchema = z.object({ versions: gameVersionsSchema });

export type ChatRecovery = {
  messages: UIMessage[];
  hasPreview: boolean;
  phase: "start" | "sessionClosed" | "queued" | "waitingForWorker" | TurnOutcome;
  received: boolean;
  session?: ChatSessionPersistedState;
  failedInputSeq?: number;
};

export async function recoverChat(
  gameId: string,
  pendingDelivery: string | undefined,
  signal: AbortSignal,
): Promise<ChatRecovery> {
  const query = pendingDelivery ? `?${new URLSearchParams({ pendingDelivery })}` : "";
  const response = await fetch(`/api/games/${encodeURIComponent(gameId)}/chat${query}`, { signal });
  if (!response.ok) throw new Error(`Chat recovery failed (${response.status})`);
  return response.json();
}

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
