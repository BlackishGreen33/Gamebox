import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { getPublishedPreview } from "@/libs/daytona/published-preview";
import { db, games } from "@/libs/db";
import { messages } from "@/libs/i18n/messages";
import { getLocale } from "@/libs/i18n/server";
import { logger } from "@/libs/observability";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublishedGame({ params }: PageProps<"/play/[gameId]/[shareId]">) {
  await connection();
  const { gameId, shareId } = await params;
  if (!z.guid().safeParse(gameId).success || !z.uuidv4().safeParse(shareId).success) notFound();

  const [game] = await db
    .select({ sandboxId: games.sandboxId })
    .from(games)
    .where(eq(games.id, gameId))
    .limit(1)
    .catch(() => {
      logger.warn("Could not look up the published game");
      return [];
    });
  if (!game?.sandboxId) notFound();

  const result = await getPublishedPreview(game.sandboxId, shareId);
  if (!result) notFound();

  const { preview, retry } = messages[await getLocale()];
  if (result.status === "unavailable") {
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-4 text-center">
        <div className="space-y-4">
          <h1 className="text-lg font-semibold">{preview.publishedUnavailable}</h1>
          <form action={`/play/${gameId}/${shareId}`} method="get">
            <Button type="submit" className="pointer-coarse:min-h-11">
              {retry}
            </Button>
          </form>
        </div>
      </main>
    );
  }
  return (
    <main className="h-dvh bg-background">
      <iframe
        src={result.url}
        title={preview.title}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms"
        allowFullScreen
        className="block size-full border-0"
      />
    </main>
  );
}
