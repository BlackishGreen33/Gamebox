import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { GameChat } from "@/components/game-chat";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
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
    <GameChat
      key={game.id}
      gameId={game.id}
      title={game.title}
      // What the thread opens with. It goes stale as the turn spends, which is
      // why it only decides whether to *offer* a turn — the agent decides
      // whether to run one, and says so itself when it won't.
      credits={await getMeteredCreditBalance(orgId)}
      initialMessages={game.messages}
      sandboxId={game.sandboxId}
    />
  );
}
