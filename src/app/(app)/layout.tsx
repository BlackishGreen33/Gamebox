import { auth } from "@clerk/nextjs/server";
import { Provider } from "jotai";
import { cookies } from "next/headers";

import { AppSidebar } from "@/components/app-sidebar";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { listGameProjects, listGames } from "@/libs/games/queries";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [{ userId, orgId }, cookieStore] = await Promise.all([auth(), cookies()]);
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const [games, projects, credits] = await Promise.all([
    listGames(),
    listGameProjects(),
    getMeteredCreditBalance(orgId),
  ]);

  return (
    <Provider key={JSON.stringify([userId, orgId])}>
      <AppSidebar
        games={games}
        projects={projects}
        credits={credits}
        canOrganize={Boolean(orgId)}
        defaultOpen={sidebarOpen}
      >
        {children}
      </AppSidebar>
    </Provider>
  );
}
