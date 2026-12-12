import * as Sentry from "@sentry/nextjs";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";

import { getPublishedPreviewUrl } from "@/libs/daytona/published-preview";
import { db, games } from "@/libs/db";
import { messages } from "@/libs/i18n/messages";
import { getLocale } from "@/libs/i18n/server";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublishedGame({ params }: PageProps<"/play/[gameId]/[shareId]">) {
  await connection();
  const { gameId, shareId } = await params;
  if (!z.guid().safeParse(gameId).success || !z.uuidv4().safeParse(shareId).success) notFound();

  const [game] = await db.select({ sandboxId: games.sandboxId }).from(games).where(eq(games.id, gameId)).limit(1);
  if (!game?.sandboxId) notFound();

  const url = await getPublishedPreviewUrl(game.sandboxId, shareId).catch((error: unknown) => {
    Sentry.captureException(error);
    return undefined;
  });
  if (!url) notFound();

  const { preview } = messages[await getLocale()];
  return (
    <main className="h-dvh bg-background">
      <iframe
        src={url}
        title={preview.title}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms"
        allowFullScreen
        className="block size-full border-0"
      />
    </main>
  );
}
