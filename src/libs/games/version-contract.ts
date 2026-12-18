import { z } from "zod";

const revision = z.string().regex(/^[0-9a-f]{64}$/);

export const gameVersionsSchema = z.object({
  revision,
  canRestore: z.boolean(),
  canPublish: z.boolean(),
  shareId: z.uuidv4().nullable(),
  checkpointable: z.boolean(),
});

export type GameVersions = z.infer<typeof gameVersionsSchema>;

export type GameVersionAction =
  { action: "confirm" | "restore" | "publish"; revision: string } | { action: "revoke"; shareId: string };
