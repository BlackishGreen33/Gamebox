import "server-only";

import { ensureGoResponse, goWeb } from "@/libs/go-web";

export async function requestConversation<T>(body: object): Promise<T> {
  const response = await goWeb("/api/conversations", { method: "POST", body });
  await ensureGoResponse(response);
  return response.json();
}

export async function collectConversationContext(references: unknown, gameId?: string) {
  const { context } = await requestConversation<{ context: string | null }>({ action: "context", gameId, references });
  return context ?? undefined;
}
