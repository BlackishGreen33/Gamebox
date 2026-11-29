"use client";

import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { CoinsIcon, MessageSquareIcon, SquarePenIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { GameMenu } from "@/components/game-menu";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { formatCredits } from "@/libs/billing/format";
import type { Game } from "@/libs/db/schema";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

export function MobileSidebarTrigger({ className }: { className?: string }) {
  const { messages } = useI18n();
  return (
    <SidebarTrigger aria-label={messages.sidebar.toggle} className={cn("size-10 shrink-0 md:hidden", className)} />
  );
}

export function AppSidebar({
  games,
  credits,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: Game[];
  credits: bigint | null;
}) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { locale, messages } = useI18n();
  const { sidebar } = messages;
  const closeMobile = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon" mobileTitle={sidebar.title} mobileDescription={sidebar.description} {...props}>
      <SidebarHeader className="flex-row items-center justify-between group-data-[collapsible=icon]:justify-center">
        <Link href="/" className="flex items-center gap-2 group-data-[collapsible=icon]:hidden">
          <Image src="/logo.svg" alt="" width={20} height={20} className="size-5" />
          <span className="font-logo text-base">Gamebox</span>
        </Link>
        <SidebarTrigger aria-label={sidebar.toggle} />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname === "/"} render={<Link href="/" onNavigate={closeMobile} />}>
                <SquarePenIcon />
                <span>{sidebar.newGame}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>{sidebar.recents}</SidebarGroupLabel>
          <SidebarGroupContent>
            {games.length === 0 ? (
              <Empty className="border p-2 group-data-[collapsible=icon]:hidden">
                <EmptyDescription className="text-xs">{sidebar.empty}</EmptyDescription>
              </Empty>
            ) : (
              <SidebarMenu className="group-data-[collapsible=icon]:hidden">
                {games.map((game) => (
                  <SidebarMenuItem key={game.id}>
                    <SidebarMenuButton
                      isActive={pathname === `/games/${game.id}`}
                      render={<Link href={`/games/${game.id}`} onNavigate={closeMobile} />}
                    >
                      <span>{game.title}</span>
                    </SidebarMenuButton>
                    {/* The same menu the game's own header has. Rendered as a
                        `SidebarMenuAction` so it sits inside the row rather
                        than beside it: the row is a link, and a button nested
                        in one would be a link that is sometimes not. Hidden
                        until the row is hovered or focused — and, once the
                        menu is open, kept visible by the trigger's
                        `aria-expanded`. */}
                    <GameMenu gameId={game.id} title={game.title} trigger={<SidebarMenuAction showOnHover />} />
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            )}
            <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
              <SidebarMenuItem>
                <Popover>
                  <PopoverTrigger
                    render={
                      <SidebarMenuButton>
                        <MessageSquareIcon />
                        <span>{sidebar.recents}</span>
                      </SidebarMenuButton>
                    }
                  />
                  <PopoverContent side="right" align="start" className="w-56 gap-1.5 p-1.5">
                    <PopoverHeader className="px-2 pt-1">
                      <PopoverTitle className="text-xs text-muted-foreground">{sidebar.recents}</PopoverTitle>
                    </PopoverHeader>
                    {games.length === 0 ? (
                      <Empty className="border p-2">
                        <EmptyDescription className="text-xs">{sidebar.empty}</EmptyDescription>
                      </Empty>
                    ) : (
                      <SidebarMenu>
                        {games.map((game) => (
                          <SidebarMenuItem key={game.id}>
                            <PopoverClose
                              nativeButton={false}
                              render={
                                <SidebarMenuButton
                                  isActive={pathname === `/games/${game.id}`}
                                  render={<Link href={`/games/${game.id}`} />}
                                >
                                  <span>{game.title}</span>
                                </SidebarMenuButton>
                              }
                            />
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    )}
                  </PopoverContent>
                </Popover>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {credits !== null && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={pathname === "/billing"}
                render={<Link href="/billing" onNavigate={closeMobile} />}
              >
                <CoinsIcon />
                <span>{sidebar.credits}</span>
              </SidebarMenuButton>
              <SidebarMenuBadge>{formatCredits(credits, locale)}</SidebarMenuBadge>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        <div className="flex items-center justify-between gap-2 px-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <OrganizationSwitcher
              appearance={{
                elements: {
                  rootBox: "w-full! max-w-full",
                  organizationSwitcherTrigger: "w-full! max-w-full justify-between!",
                  organizationPreview: "min-w-0",
                  organizationPreviewTextContainer: "min-w-0",
                  organizationPreviewMainIdentifier: "truncate",
                },
              }}
            />
          </div>
          <UserButton />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
