import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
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
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 md:px-5">
        <div className="flex min-w-0 items-center gap-1.5">
          <MobileSidebarTrigger />
          <h1 className="truncate font-heading text-sm font-semibold sm:text-base" title={game.title}>
            {game.title}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSelector />
          <GameMenu gameId={game.id} title={game.title} />
        </div>
      </header>
      <GameChat
        key={game.id}
        gameId={game.id}
        // What the thread opens with. It goes stale as the turn spends, which is
        // why it only decides whether to *offer* a turn — the agent decides
        // whether to run one, and says so itself when it won't.
        credits={await getMeteredCreditBalance(orgId)}
        initialMessages={game.messages}
        modelId={getGameModelId()}
        sandboxId={game.sandboxId}
      />
    </div>
  );
}
