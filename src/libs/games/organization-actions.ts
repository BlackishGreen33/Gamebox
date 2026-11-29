"use server";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { db, gameProjects } from "@/libs/db";
import { findProjectInOrganization } from "@/libs/games/queries";
import { TITLE_MAX_LENGTH } from "@/libs/games/title";

const projectName = z.string().trim().min(1).max(TITLE_MAX_LENGTH);
const projectChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), title: projectName }),
  z.object({ kind: z.literal("rename"), id: z.guid(), title: projectName }),
  z.object({ kind: z.literal("remove"), id: z.guid() }),
]);

export async function organizeProject(change: z.infer<typeof projectChange>) {
  const { userId, orgId } = await auth();
  if (!userId || !orgId) throw new Error("Unauthorized");
  const next = projectChange.parse(change);

  if (next.kind === "create") {
    await db.insert(gameProjects).values({ orgId, title: next.title });
    refresh();
    return;
  }

  if (!(await findProjectInOrganization(next.id, orgId))) throw new Error("Project not found");
  const scope = and(eq(gameProjects.id, next.id), eq(gameProjects.orgId, orgId));
  switch (next.kind) {
    case "rename":
      await db.update(gameProjects).set({ title: next.title }).where(scope);
      break;
    case "remove":
      await db.delete(gameProjects).where(scope);
      break;
  }
  refresh();
}
