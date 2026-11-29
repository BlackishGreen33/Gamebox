import { auth } from "@clerk/nextjs/server";

import { AppSidebar } from "@/components/app-sidebar";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { listGameProjects, listGames } from "@/libs/games/queries";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { orgId } = await auth();
  const [games, projects, credits] = await Promise.all([
    listGames(),
    listGameProjects(),
    getMeteredCreditBalance(orgId),
  ]);

  return (
    <AppSidebar games={games} projects={projects} credits={credits} canOrganize={Boolean(orgId)}>
      {children}
    </AppSidebar>
  );
}
