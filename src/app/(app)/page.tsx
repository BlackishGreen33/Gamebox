import { auth } from "@clerk/nextjs/server";

import { NewGameComposer } from "@/components/workspace/new-game-composer";

export default async function Page() {
  const { userId, orgId } = await auth.protect({ unauthenticatedUrl: "/sign-in" });
  return <NewGameComposer userId={userId} hasWorkspace={Boolean(orgId)} />;
}
