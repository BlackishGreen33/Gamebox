import "server-only";

import type { UIMessage } from "ai";
import { z } from "zod";

import { ensureGoResponse, goWeb } from "@/libs/go-web";
import type { SidebarGame, SidebarProject } from "@/types/sidebar";

export async function getWorkspace(): Promise<{ games: SidebarGame[]; projects: SidebarProject[] }> {
  const response = await goWeb("/api/workspace");
  await ensureGoResponse(response);
  return response.json();
}

export async function getGamePage(id: string): Promise<
  | {
      id: string;
      title: string;
      forkedFromId: string | null;
      hasPreview: boolean;
      messages: UIMessage[];
    }
  | undefined
> {
  if (!z.guid().safeParse(id).success) return;
  const response = await goWeb(`/api/games/${id}`);
  if (response.status === 404) return;
  await ensureGoResponse(response);
  return response.json();
}
