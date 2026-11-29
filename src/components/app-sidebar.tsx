"use client";

import { CoinsIcon, SearchIcon, SettingsIcon, SquarePenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { GameMenu } from "@/components/game-menu";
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

const ConversationSearch = dynamic(() =>
  import("@/components/conversation-search").then((module) => module.ConversationSearch),
);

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
  games: Pick<Game, "id" | "title">[];
  credits: bigint | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  const { locale, messages } = useI18n();
  const { sidebar } = messages;
  const [searchOpen, setSearchOpen] = useState(false);
  const closeMobile = () => setOpenMobile(false);
  const recentTargets = games
    .slice(0, 3)
    .filter(({ id }) => pathname !== `/games/${id}`)
    .slice(0, 2);

  useEffect(() => {
    function handleSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.key.toLowerCase() !== "k") return;
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      setSearchOpen((open) => !open);
    }

    window.addEventListener("keydown", handleSearch);
    return () => window.removeEventListener("keydown", handleSearch);
  }, []);

  return (
    <>
      <Sidebar collapsible="icon" mobileTitle={sidebar.title} mobileDescription={sidebar.description} {...props}>
        <SidebarHeader className="h-14 flex-row items-center justify-between px-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
          <Link
            href="/"
            onNavigate={closeMobile}
            className="flex items-center gap-2 group-data-[collapsible=icon]:hidden"
          >
            <Image src="/logo.svg" alt="" width={22} height={22} className="size-5.5" />
            <span className="font-logo text-base">Gamebox</span>
          </Link>
          <SidebarTrigger
            aria-label={isMobile ? messages.close : sidebar.toggle}
            className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          />
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="pt-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={sidebar.newGame}
                  isActive={pathname === "/"}
                  render={
                    <Link href="/" onNavigate={closeMobile} aria-current={pathname === "/" ? "page" : undefined} />
                  }
                  className="pointer-coarse:min-h-11"
                >
                  <SquarePenIcon />
                  <span>{sidebar.newGame}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={sidebar.search}
                  aria-keyshortcuts="Control+K Meta+K"
                  aria-haspopup="dialog"
                  aria-expanded={searchOpen}
                  className="pointer-coarse:min-h-11"
                  onClick={() => setSearchOpen(true)}
                  onPointerEnter={warmSearch}
                  onFocus={warmSearch}
                >
                  <SearchIcon />
                  <span>{sidebar.search}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel>{sidebar.recents}</SidebarGroupLabel>
            <SidebarGroupContent>
              {games.length === 0 ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">{sidebar.empty}</p>
              ) : (
                <SidebarMenu>
                  {games.map((game) => (
                    <SidebarMenuItem key={game.id}>
                      <SidebarMenuButton
                        isActive={pathname === `/games/${game.id}`}
                        className="pr-8 pointer-coarse:min-h-11"
                        render={
                          <ConversationLink
                            href={`/games/${game.id}`}
                            onNavigate={closeMobile}
                            aria-current={pathname === `/games/${game.id}` ? "page" : undefined}
                            eager={recentTargets.some(({ id }) => id === game.id)}
                          />
                        }
                      >
                        <span>{game.title}</span>
                      </SidebarMenuButton>
                      <GameMenu gameId={game.id} title={game.title} trigger={<SidebarMenuAction showOnHover />} />
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="border-t border-border/60 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <SidebarMenu>
            {credits !== null && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={sidebar.credits}
                  isActive={pathname === "/billing"}
                  render={
                    <Link
                      href="/billing"
                      prefetch={false}
                      onNavigate={closeMobile}
                      aria-current={pathname === "/billing" ? "page" : undefined}
                    />
                  }
                  className="pointer-coarse:min-h-11"
                >
                  <CoinsIcon />
                  <span>{sidebar.credits}</span>
                </SidebarMenuButton>
                <SidebarMenuBadge>{formatCredits(credits, locale)}</SidebarMenuBadge>
              </SidebarMenuItem>
            )}
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={messages.settings.title}
                isActive={pathname === "/settings"}
                render={
                  <Link
                    href="/settings"
                    prefetch={pathname !== "/settings"}
                    onNavigate={closeMobile}
                    aria-current={pathname === "/settings" ? "page" : undefined}
                  />
                }
                className="pointer-coarse:min-h-11"
              >
                <SettingsIcon />
                <span>{messages.settings.title}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      {searchOpen && (
        <ConversationSearch
          games={games}
          onOpenChange={setSearchOpen}
          onSelect={(id) => {
            setSearchOpen(false);
            closeMobile();
            router.push(`/games/${id}`);
          }}
        />
      )}
    </>
  );
}

function warmSearch() {
  void import("@/components/conversation-search");
}

function ConversationLink({ eager, children, ...props }: React.ComponentProps<typeof Link> & { eager: boolean }) {
  const [hasIntent, setHasIntent] = useState(false);
  const warm = () => setHasIntent(true);

  return (
    <Link
      {...props}
      prefetch={props["aria-current"] === "page" ? false : eager || hasIntent ? true : "auto"}
      onMouseEnter={warm}
      onFocus={warm}
      onTouchStart={warm}
    >
      <ConversationLinkPending />
      {children}
    </Link>
  );
}

function ConversationLinkPending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-1/2 right-8 size-1.5 -translate-y-1/2 rounded-full bg-primary",
        pending ? "opacity-100 transition-opacity delay-150 duration-150 motion-reduce:duration-0" : "opacity-0",
      )}
    />
  );
}
