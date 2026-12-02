import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }) });
const previewErrorSchema = z.object({ error: z.string() });

export class PreviewRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function useGamePreview(gameId: string, revision: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["game-preview", gameId, revision],
    enabled,
    queryFn: async ({ signal }) => {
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
}
