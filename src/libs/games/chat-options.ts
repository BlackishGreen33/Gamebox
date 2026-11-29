import { z } from "zod";

import { conversationReference, MAX_CONVERSATION_REFERENCES } from "./conversation-reference";

export const gameModes = ["auto", "chat", "plan", "build"] as const;
export type GameMode = (typeof gameModes)[number];
export const MAX_GAME_ASSET_BYTES = 4 * 1024 * 1024;
export const MAX_GAME_TRIANGLES = 100_000;
export const GAME_CHAT_QUEUE_TTL = "45s";

export const gameAssetPath = z
  .string()
  .regex(/^assets\/[\w-]+\.(glb|gltf)$/)
  .max(110);

const chatOptions = z.object({
  gameboxMode: z.enum(gameModes).optional(),
  gameboxAsset: gameAssetPath.optional(),
  gameboxSentAt: z.iso.datetime().optional().catch(undefined),
  gameboxReferences: z.array(conversationReference).max(MAX_CONVERSATION_REFERENCES).optional(),
});

export type GameChatOptions = z.infer<typeof chatOptions>;

export function readGameChatOptions(value: unknown): GameChatOptions | undefined {
  return chatOptions.safeParse(value).data;
}
