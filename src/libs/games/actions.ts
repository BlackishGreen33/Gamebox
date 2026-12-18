"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { GameChatOptions } from "@/libs/games/chat-options";
import { ensureGoResponse, goWeb } from "@/libs/go-web";

type AssetFailure = "invalidAsset" | "assetTooLarge" | "assetTooComplex" | "assetUploadFailed";
type CreateFailure =
  AssetFailure | "createFailed" | "organizationRequired" | "projectUnavailable" | "referenceUnavailable";

export async function createGame(
  prompt: string,
  mode = "auto",
  attachment?: FormData,
  options?: { projectId?: string; references?: GameChatOptions["gameboxReferences"] },
): Promise<{ id: string } | CreateFailure> {
  const body = new FormData();
  body.set("prompt", typeof prompt === "string" ? prompt : "");
  body.set("mode", mode);
  if (attachment !== undefined) {
    const asset = attachment instanceof FormData ? attachment.get("asset") : null;
    body.set("asset", asset ?? "");
  }
  if (options?.projectId) body.set("projectId", options.projectId);
  if (options?.references !== undefined) body.set("references", JSON.stringify(options.references));

  const response = await goWeb("/api/games", { method: "POST", body });
  if (response.status === 401) return "organizationRequired";
  const result = (await response.json()) as { id: string } | { error: CreateFailure };
  if ("error" in result) {
    switch (result.error) {
      case "projectUnavailable":
      case "referenceUnavailable":
      case "invalidAsset":
      case "assetTooLarge":
      case "assetTooComplex":
      case "assetUploadFailed":
        return result.error;
      default:
        return "createFailed";
    }
  }
  refresh();
  return result;
}

export async function uploadGameAsset(
  gameId: string,
  form: FormData,
): Promise<{ path: string; error?: never } | { error: AssetFailure; path?: never }> {
  const body = form instanceof FormData ? form : new FormData();
  const response = await goWeb(`/api/games/${encodeURIComponent(gameId)}/assets`, { method: "POST", body });
  if (response.status === 401 || response.status === 404) await ensureGoResponse(response);
  return response.json();
}

export async function deleteGame(gameId: string, returnHome: boolean) {
  const response = await goWeb(`/api/games/${encodeURIComponent(gameId)}`, { method: "DELETE", body: null });
  await ensureGoResponse(response);
  refresh();
  if (returnHome) redirect("/");
}
