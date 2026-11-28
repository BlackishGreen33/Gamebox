import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { GameChat } from "@/components/game-chat";
import { GameMenu } from "@/components/game-menu";
import { LanguageSelector } from "@/components/language-selector";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { getGameModelId } from "@/libs/games/models";
import { getGame } from "@/libs/games/queries";

export default async function GamePage({ params }: PageProps<"/games/[id]">) {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });

  const { orgId } = await auth();
  const { id } = await params;
  const game = await getGame(id);

  if (!game) {
    notFound();
  }

  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
        <span className="truncate font-heading text-sm font-medium">{game.title}</span>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSelector />
          <GameMenu gameId={game.id} title={game.title} />
        </div>
      </header>
      <GameChat
        gameId={game.id}
        // What the thread opens with. It goes stale as the turn spends, which is
        // why it only decides whether to *offer* a turn — the agent decides
        // whether to run one, and says so itself when it won't.
        credits={await getMeteredCreditBalance(orgId)}
        initialMessages={game.messages}
        modelId={getGameModelId()}
        sandboxId={game.sandboxId}
        // The chat session the last turn persisted. Absent until a game has had
        // one, and the token may already have expired — the transport refreshes
        // it through the mint action on a 401.
        initialSession={
          game.chatAccessToken
            ? {
                publicAccessToken: game.chatAccessToken,
                lastEventId: game.chatLastEventId ?? undefined,
              }
            : undefined
        }
      />
    </div>
  );
}
