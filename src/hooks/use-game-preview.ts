import { useQuery } from "@tanstack/react-query";
import axios, { isAxiosError } from "axios";
import { z } from "zod";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }) });
const previewErrorSchema = z.object({ error: z.string() });

export function useGamePreview(gameId: string, revision: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["game-preview", gameId, revision],
    enabled,
    queryFn: async ({ signal }) => {
      const requestedAt = Date.now();
      try {
        const { data } = await axios.get<unknown>(`/api/games/${gameId}/preview`, {
          signal,
          timeout: 45_000,
        });
        return {
          ...previewSchema.parse(data),
          revision,
          key: crypto.randomUUID(),
          refreshAt: requestedAt + 59 * 60_000,
        };
      } catch (error) {
        if (signal.aborted) throw error;

        const response = isAxiosError<unknown>(error) ? error.response : undefined;
        if (response?.status === 409) return null;

        const body = response?.data;
        const message = previewErrorSchema.safeParse(body).data?.error;
        throw new Error(message ?? "Preview is unavailable", { cause: error });
      }
    },
    staleTime: 60_000,
    gcTime: 2 * 60_000,
    networkMode: "always",
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}
