import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { PreviewRequestError, requestGamePreview, requestGameVersionChange } from "@/client/http";
import type { GameVersionAction } from "@/libs/games/version-contract";

type GamePreview = NonNullable<Awaited<ReturnType<typeof requestGamePreview>>> & {
  revision: string | undefined;
  key: string;
  refreshAt: number;
};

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
        const preview = await requestGamePreview(gameId, requestSignal);
        if (!preview) return null;

        return {
          ...preview,
          revision,
          key: crypto.randomUUID(),
          refreshAt: requestedAt + 59 * 60_000,
        };
      } catch (error) {
        if (signal.aborted || error instanceof PreviewRequestError) throw error;
        throw new Error("Preview is unavailable", { cause: error });
      }
    },
    staleTime: Infinity,
    gcTime: 0,
    networkMode: "always",
    retry: (failures, error) => failures === 0 && error instanceof PreviewRequestError && error.status >= 500,
    retryDelay: 150,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const updateVersions = useCallback(
    async (key: string, action: GameVersionAction) => {
      const { versions } = await requestGameVersionChange(gameId, action);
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
