"use server";

import { refresh } from "next/cache";

import { ensureGoResponse, goWeb } from "@/libs/go-web";

type ProjectChange =
  { kind: "create"; title: string } | { kind: "rename"; id: string; title: string } | { kind: "remove"; id: string };

export async function organizeProject(change: ProjectChange) {
  await ensureGoResponse(await goWeb("/api/projects", { method: "POST", body: change }));
  refresh();
}

export async function renameGame(id: string, title: string) {
  const response = await goWeb(`/api/games/${encodeURIComponent(id)}`, { method: "PATCH", body: { title } });
  await ensureGoResponse(response);
  const { changed } = (await response.json()) as { changed: boolean };
  if (changed) refresh();
}
