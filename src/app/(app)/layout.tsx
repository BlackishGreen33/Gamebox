import { auth } from "@clerk/nextjs/server";
import { Provider } from "jotai";
import { cookies } from "next/headers";

import { AppSidebar } from "@/components/app-sidebar";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { getModelRates } from "@/libs/billing/pricing";
import { listGameProjects, listGames } from "@/libs/games/queries";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [{ userId, orgId }, cookieStore] = await Promise.all([auth(), cookies()]);
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const games = listGames();
  const projects = listGameProjects();
  const credits = getModelRates() ? getMeteredCreditBalance(orgId) : undefined;

  return (
    <Provider key={JSON.stringify([userId, orgId])}>
      <AppSidebar {...{ games, projects, credits }} canOrganize={Boolean(orgId)} defaultOpen={sidebarOpen}>
        {children}
      </AppSidebar>
    </Provider>
  );
}
