import { auth } from "@clerk/nextjs/server";

import { NewGameComposer } from "@/components/new-game-composer";
import { findProjectInOrganization } from "@/libs/games/queries";

export default async function Page({ searchParams }: PageProps<"/">) {
  const { orgId } = await auth.protect({ unauthenticatedUrl: "/sign-in" });
  const { project } = await searchParams;
  const selected = typeof project === "string" && orgId ? await findProjectInOrganization(project, orgId) : undefined;

  return <NewGameComposer key={selected?.id} project={selected} />;
}
