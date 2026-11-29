import { z } from "zod";

const gameChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin"), value: z.boolean() }),
  z.object({ kind: z.literal("unread"), value: z.boolean() }),
  z.object({ kind: z.literal("archive"), value: z.boolean() }),
  z.object({ kind: z.literal("project"), value: z.guid().nullable() }),
]);

const projectChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin"), id: z.guid(), value: z.boolean() }),
  z.object({ kind: z.literal("archive"), id: z.guid() }),
]);

export const sidebarChange = z.union([z.object({ gameId: z.guid(), change: gameChange }), projectChange]);

export type GameChange = z.infer<typeof gameChange>;
export type ProjectSidebarChange = z.infer<typeof projectChange>;
export type SidebarChange = z.infer<typeof sidebarChange>;
