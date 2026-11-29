import { auth } from "@clerk/nextjs/server";

import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { getMeteredCreditBalance } from "@/libs/billing/ledger";
import { listGames } from "@/libs/games/queries";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { orgId } = await auth();
  const [games, credits] = await Promise.all([listGames(), getMeteredCreditBalance(orgId)]);

  return (
    <SidebarProvider>
      <AppSidebar games={games} credits={credits} />
      <SidebarInset className="min-w-0">{children}</SidebarInset>
    </SidebarProvider>
  );
}
