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

export const gameVersionActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["confirm", "restore", "publish"]), revision }),
  z.object({ action: z.literal("revoke"), shareId: z.uuidv4() }),
]);

export type GameVersionAction = z.infer<typeof gameVersionActionSchema>;
