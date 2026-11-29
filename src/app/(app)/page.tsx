import { auth } from "@clerk/nextjs/server";

import { NewGameComposer } from "@/components/new-game-composer";
import { getGameModelId } from "@/libs/games/models";

export default async function Page() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });
  return <NewGameComposer modelId={getGameModelId()} />;
}
