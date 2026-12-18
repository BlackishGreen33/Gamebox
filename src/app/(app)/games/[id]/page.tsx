import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { GameChat } from "@/components/chat/game-chat";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { getGamePage } from "@/libs/games/workspace";

export default async function GamePage({ params }: PageProps<"/games/[id]">) {
  const [{ orgId }, { id }] = await Promise.all([auth.protect({ unauthenticatedUrl: "/sign-in" }), params]);
  const [game, credits] = await Promise.all([getGamePage(id), getMeteredCreditBalance(orgId)]);

  if (!game) {
    notFound();
  }

  return (
    <GameChat
      key={game.id}
      gameId={game.id}
      title={game.title}
      forkedFromId={game.forkedFromId}
      // What the thread opens with. It goes stale as the turn spends, which is
      // why it only decides whether to *offer* a turn — the agent decides
      // whether to run one, and says so itself when it won't.
      credits={credits}
      initialMessages={game.messages}
      hasPreview={game.hasPreview}
    />
  );
}
