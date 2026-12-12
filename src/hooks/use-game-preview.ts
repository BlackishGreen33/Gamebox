import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { z } from "zod";

import { type GameVersionAction, gameVersionsSchema } from "@/libs/games/version-contract";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }), versions: gameVersionsSchema.optional() });
const previewErrorSchema = z.object({ error: z.string() });
const versionsResponseSchema = z.object({ versions: gameVersionsSchema });

type GamePreview = z.infer<typeof previewSchema> & {
  revision: string | undefined;
  key: string;
  refreshAt: number;
};

export class PreviewRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function useGamePreview(gameId: string, revision: string | undefined, enabled: boolean) {
  const queryClient = useQueryClient();
  const {
    data,
    error: queryError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["game-preview", gameId, revision],
    enabled,
    queryFn: async ({ signal }): Promise<GamePreview | null> => {
      const requestedAt = Date.now();
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(45_000)]);
      try {
        const response = await fetch(`/api/games/${gameId}/preview`, { signal: requestSignal });
        if (response.status === 409) return null;

        const body: unknown = await response.json().catch(() => undefined);
        requestSignal.throwIfAborted();
        if (!response.ok) {
          const message = previewErrorSchema.safeParse(body).data?.error;
          throw new PreviewRequestError(response.status, message ?? "Preview is unavailable");
        }

        return {
          ...previewSchema.parse(body),
          revision,
          key: crypto.randomUUID(),
          refreshAt: requestedAt + 59 * 60_000,
        };
      } catch (error) {
        if (signal.aborted || error instanceof PreviewRequestError) throw error;
        throw new Error("Preview is unavailable", { cause: error });
      }
    },
    staleTime: 60_000,
    gcTime: 2 * 60_000,
    networkMode: "always",
    retry: (failures, error) => failures === 0 && error instanceof PreviewRequestError && error.status >= 500,
    retryDelay: 150,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const updateVersions = useCallback(
    async (key: string, action: GameVersionAction) => {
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

      const { versions } = (
        action.action === "revoke" ? versionsResponseSchema.partial() : versionsResponseSchema
      ).parse(body);
      if (action.action === "restore") return;

      queryClient.setQueryData<GamePreview | null>(["game-preview", gameId, revision], (current) => {
        if (current?.key !== key) return current;
        if (versions) return { ...current, versions };
        if (action.action === "revoke" && current.versions?.shareId === action.shareId) {
          return { ...current, versions: { ...current.versions, shareId: null } };
        }
        return current;
      });
    },
    [gameId, queryClient, revision],
  );

  return { data, error: queryError, isFetching, refetch, updateVersions };
}
