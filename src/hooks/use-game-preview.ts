import { useQuery } from "@tanstack/react-query";
import axios, { isAxiosError } from "axios";
import { z } from "zod";

const previewSchema = z.object({ url: z.url({ protocol: /^https$/ }) });
const previewErrorSchema = z.object({ error: z.string() });

export function useGamePreview(gameId: string, revision: number) {
  return useQuery({
    queryKey: ["game-preview", gameId, revision],
    queryFn: async ({ signal }) => {
      try {
        const { data } = await axios.get<unknown>(`/api/games/${gameId}/preview`, {
          signal,
        });
        return { ...previewSchema.parse(data), revision };
      } catch (error) {
        if (signal.aborted) throw error;

        const body = isAxiosError<unknown>(error) ? error.response?.data : undefined;
        const message = previewErrorSchema.safeParse(body).data?.error;
        throw new Error(message ?? "Preview is unavailable", { cause: error });
      }
    },
    gcTime: 0,
    networkMode: "always",
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}
