"use client";

import {
  ArchiveIcon,
  ChevronRightIcon,
  CoinsIcon,
  FolderIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";

import { GameMenu } from "@/components/game-menu";
import { NameDialog } from "@/components/name-dialog";
import { ProjectMenu } from "@/components/project-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { formatCredits } from "@/libs/billing/format";
import { conversationHref } from "@/libs/games/conversation-reference";
import { organizeGame, organizeProject } from "@/libs/games/organization-actions";
import type { SidebarGame, SidebarProject } from "@/libs/games/queries";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

const ConversationSearch = dynamic(() =>
  import("@/components/conversation-search").then((module) => module.ConversationSearch),
);

const ConversationsContext = createContext<{ games: SidebarGame[]; projects: SidebarProject[] } | null>(null);

export function HeaderGameMenu({ gameId }: { gameId: string }) {
  const context = useContext(ConversationsContext);
  const game = context?.games.find(({ id }) => id === gameId);
  return game && context ? <GameMenu game={game} projects={context.projects} /> : null;
}

export function MobileSidebarTrigger({ className }: { className?: string }) {
  const { messages } = useI18n();
  return (
    <SidebarTrigger aria-label={messages.sidebar.toggle} className={cn("size-10 shrink-0 md:hidden", className)} />
  );
}

export function AppSidebar({
  children,
  games,
  projects,
  credits,
  canOrganize,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: SidebarGame[];
  projects: SidebarProject[];
  credits: bigint | null;
  canOrganize: boolean;
}) {
  return (
    <SidebarProvider>
      <WorkspaceSidebar {...{ games, projects, credits, canOrganize }} {...props} />
      <ConversationsContext.Provider value={{ games, projects }}>
        <SidebarInset className="min-w-0">{children}</SidebarInset>
      </ConversationsContext.Provider>
    </SidebarProvider>
  );
}

function WorkspaceSidebar({
  games,
  projects,
  credits,
  canOrganize,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: SidebarGame[];
  projects: SidebarProject[];
  credits: bigint | null;
  canOrganize: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  const { locale, messages } = useI18n();
  const { conversations, sidebar } = messages;
  const [searchOpen, setSearchOpen] = useState(false);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const closeMobile = () => setOpenMobile(false);
  const activeGames = games.filter(({ archived }) => !archived);
  const pinnedGames = activeGames.filter(({ pinned }) => pinned);
  const archivedGames = games.filter(({ archived }) => archived);
  const unfiledGames = activeGames.filter(({ projectId, pinned }) => !projectId && !pinned);
  const sortedProjects = projects.toSorted((a, b) => Number(b.pinned) - Number(a.pinned));
  const recentTargets = activeGames
    .slice(0, 3)
    .filter(({ id }) => pathname !== `/games/${id}`)
    .slice(0, 2);

  const lastOpenedPath = useRef<string>(null);
  const readOnOpen = useEffectEvent((path: string) => {
    const unread = games.find((game) => game.unread && path === conversationHref({ gameId: game.id }));
    if (unread) void organizeGame(unread.id, { kind: "unread", value: false }).catch(() => {});
  });
  useEffect(() => {
    if (lastOpenedPath.current === pathname) return;
    lastOpenedPath.current = pathname;
    readOnOpen(pathname);
  }, [pathname]);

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

  function renderRows(rows: SidebarGame[]) {
    return (
      <SidebarMenu>
        {rows.map((game) => {
          const href = conversationHref({ gameId: game.id });
          return (
            <SidebarMenuItem key={game.id}>
              <SidebarMenuButton
                isActive={pathname === href}
                className="pointer-coarse:min-h-11"
                render={
                  <ConversationLink
                    href={href}
                    onNavigate={closeMobile}
                    aria-current={pathname === href ? "page" : undefined}
                    eager={recentTargets.some(({ id }) => id === game.id)}
                  />
                }
              >
                {game.unread && (
                  <span
                    role="img"
                    aria-label={conversations.unread}
                    className="size-1.5 shrink-0 rounded-full bg-primary"
                  />
                )}
                <span className={cn(game.unread && "font-medium")}>{game.title}</span>
              </SidebarMenuButton>
              <GameMenu game={game} projects={sortedProjects} trigger={<SidebarMenuAction showOnHover />} />
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    );
  }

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
          {pinnedGames.length > 0 && (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>{conversations.pinned}</SidebarGroupLabel>
              <SidebarGroupContent>{renderRows(pinnedGames)}</SidebarGroupContent>
            </SidebarGroup>
          )}
          {canOrganize && (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>{conversations.projects}</SidebarGroupLabel>
              <SidebarGroupAction
                aria-label={conversations.newProject}
                title={conversations.newProject}
                onClick={() => setProjectDialogOpen(true)}
              >
                <PlusIcon />
              </SidebarGroupAction>
              <SidebarGroupContent>
                <SidebarMenu>
                  {sortedProjects.map((project) => {
                    const rows = activeGames.filter(({ projectId }) => projectId === project.id);
                    return (
                      <SidebarMenuItem key={project.id}>
                        <Collapsible defaultOpen>
                          <SidebarMenuButton
                            render={<CollapsibleTrigger />}
                            className="group/project pr-14 pointer-coarse:min-h-11"
                          >
                            <ChevronRightIcon className="size-3! text-muted-foreground transition-transform group-data-panel-open/project:rotate-90" />
                            {project.pinned ? <PinIcon /> : <FolderIcon />}
                            <span>{project.title}</span>
                          </SidebarMenuButton>
                          <SidebarMenuAction
                            showOnHover
                            className="right-7"
                            render={<Link href={`/?project=${project.id}`} onNavigate={closeMobile} />}
                            aria-label={conversations.newProjectChat.replace("{title}", () => project.title)}
                            title={sidebar.newGame}
                          >
                            <SquarePenIcon />
                          </SidebarMenuAction>
                          <ProjectMenu project={project} hasChats={rows.length > 0} />
                          <CollapsibleContent className="ml-3 border-l border-sidebar-border pl-2">
                            {renderRows(rows)}
                          </CollapsibleContent>
                        </Collapsible>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
          {(unfiledGames.length > 0 || activeGames.length === 0) && (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>{sidebar.recents}</SidebarGroupLabel>
              <SidebarGroupContent>
                {unfiledGames.length ? (
                  renderRows(unfiledGames)
                ) : (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">{sidebar.empty}</p>
                )}
              </SidebarGroupContent>
            </SidebarGroup>
          )}
          {archivedGames.length > 0 && (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <Collapsible>
                <SidebarGroupLabel render={<CollapsibleTrigger />} className="group/archive w-full gap-2">
                  <ArchiveIcon />
                  {conversations.archived}
                  <ChevronRightIcon className="ml-auto size-3! transition-transform group-data-panel-open/archive:rotate-90" />
                </SidebarGroupLabel>
                <CollapsibleContent>{renderRows(archivedGames)}</CollapsibleContent>
              </Collapsible>
            </SidebarGroup>
          )}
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
      {projectDialogOpen && (
        <NameDialog
          title={conversations.newProject}
          label={conversations.createProject}
          error={conversations.changeFailed}
          onSave={(title) => organizeProject({ kind: "create", title })}
          onClose={() => setProjectDialogOpen(false)}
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
