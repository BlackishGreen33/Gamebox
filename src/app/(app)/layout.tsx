import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";

import { AppSidebar } from "@/components/workspace/app-sidebar";
import { getModelRates } from "@/libs/billing/pricing";
import { getMeteredCreditBalance } from "@/libs/billing/web";
import { getWorkspace } from "@/libs/games/workspace";

import { WorkspaceProviders } from "./workspace-providers";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [{ userId, orgId }, cookieStore] = await Promise.all([auth(), cookies()]);
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const workspace = userId && orgId ? getWorkspace() : Promise.resolve({ games: [], projects: [] });
  const games = workspace.then((data) => data.games);
  const projects = workspace.then((data) => data.projects);
  const credits = userId && getModelRates() ? getMeteredCreditBalance() : undefined;

  return (
    <WorkspaceProviders key={JSON.stringify([userId, orgId])}>
      <AppSidebar {...{ games, projects, credits }} canOrganize={Boolean(orgId)} defaultOpen={sidebarOpen}>
        {children}
      </AppSidebar>
    </WorkspaceProviders>
  );
}
