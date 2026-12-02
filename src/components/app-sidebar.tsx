"use client";

import { useMutation } from "@tanstack/react-query";
import { atom, useAtom, useSetAtom } from "jotai";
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
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
} from "react";

import { ConversationSearch } from "@/components/conversation-search";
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
import { Spinner } from "@/components/ui/spinner";
import { ActionTooltip } from "@/components/ui/tooltip";
import { formatCredits } from "@/libs/billing/format";
import { conversationHref } from "@/libs/games/conversation-reference";
import { organizeProject } from "@/libs/games/organization-actions";
import type { SidebarGame, SidebarProject } from "@/libs/games/queries";
import type { GameChange, ProjectSidebarChange, SidebarChange } from "@/libs/games/sidebar-change";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

type SidebarData = { games: SidebarGame[]; projects: SidebarProject[] };
type ChangeGame = (gameId: string, change: GameChange) => Promise<void>;
type Navigate = (href: string) => void;

const ConversationsContext = createContext<(SidebarData & { changeGame: ChangeGame }) | null>(null);
const composerFocus = atom<{ projectId: string | null } | null>(null);

function updateSidebar(data: SidebarData, action: SidebarChange): SidebarData {
  if ("gameId" in action) {
    const { change, gameId } = action;
    return {
      ...data,
      games: data.games.map((game) => {
        if (game.id !== gameId) return game;
        switch (change.kind) {
          case "pin":
            return { ...game, pinned: change.value };
          case "archive":
            return { ...game, archived: change.value };
          case "project":
            return { ...game, projectId: change.value };
          case "unread":
            return { ...game, unread: change.value };
        }
      }),
    };
  }
  if (action.kind === "pin") {
    return {
      ...data,
      projects: data.projects.map((project) =>
        project.id === action.id ? { ...project, pinned: action.value } : project,
      ),
    };
  }
  return {
    ...data,
    games: data.games.map((game) =>
      game.projectId === action.id && !game.archived ? { ...game, archived: true } : game,
    ),
  };
}

export function useSidebarProjects() {
  return useContext(ConversationsContext)?.projects;
}

export function useNewChatFocus(projectId: string | null, input: RefObject<HTMLTextAreaElement | null>) {
  const [request, setRequest] = useAtom(composerFocus);
  const { openMobile } = useSidebar();

  useEffect(() => {
    if (openMobile || request?.projectId !== projectId) return;
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      setRequest(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [input, openMobile, projectId, request, setRequest]);
}

function NewChatLink({
  projectId = null,
  navigate,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  projectId?: string | null;
  navigate: Navigate;
}) {
  const { setOpenMobile } = useSidebar();
  const setComposerFocus = useSetAtom(composerFocus);
  const pathname = usePathname();
  const router = useRouter();
  const href = projectId ? `/?project=${projectId}` : "/";
  const prefetch = () => {
    if (pathname !== "/" && projectId) router.prefetch(href);
  };

  return (
    <Link
      {...props}
      href={href}
      prefetch={pathname === "/" ? false : projectId ? "auto" : true}
      onMouseEnter={prefetch}
      onFocus={prefetch}
      onTouchStart={prefetch}
      onNavigate={(event) => {
        event.preventDefault();
        const location = window.location;
        if (location.pathname === "/") {
          if (`${location.pathname}${location.search}` !== href) window.history.pushState(null, "", href);
        } else {
          navigate(href);
        }
        setOpenMobile(false);
        setComposerFocus({ projectId });
      }}
    />
  );
}

export function HeaderGameMenu({ gameId }: { gameId: string }) {
  const context = useContext(ConversationsContext);
  const game = context?.games.find(({ id }) => id === gameId);
  return game && context ? <GameMenu game={game} projects={context.projects} onOrganize={context.changeGame} /> : null;
}

export function MobileSidebarTrigger({ className }: { className?: string }) {
  const { messages } = useI18n();
  return (
    <ActionTooltip label={messages.sidebar.toggle}>
      <SidebarTrigger aria-label={messages.sidebar.toggle} className={cn("size-10 shrink-0 md:hidden", className)} />
    </ActionTooltip>
  );
}

export function AppSidebar({
  children,
  games: savedGames,
  projects: savedProjects,
  credits,
  canOrganize,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: SidebarGame[];
  projects: SidebarProject[];
  credits: bigint | null;
  canOrganize: boolean;
}) {
  const [sidebar, setSidebar] = useState<{
    source: SidebarData;
    saved: SidebarData;
    pending: SidebarChange[];
  }>(() => {
    const source = { games: savedGames, projects: savedProjects };
    return { source, saved: source, pending: [] };
  });
  if (sidebar.source.games !== savedGames || sidebar.source.projects !== savedProjects) {
    const source = { games: savedGames, projects: savedProjects };
    setSidebar({ ...sidebar, source, saved: source });
  }
  const { games, projects } = sidebar.pending.reduce(updateSidebar, sidebar.saved);

  const { mutateAsync: saveSidebarChange } = useMutation({
    // Project-wide archive also changes games, so all sidebar writes preserve click order.
    scope: { id: "sidebar" },
    networkMode: "always",
    onMutate: (change: SidebarChange) => {
      setSidebar((current) => ({ ...current, pending: [...current.pending, change] }));
    },
    mutationFn: async (change: SidebarChange) => {
      const response = await fetch("/api/sidebar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (response.status !== 204) throw new Error("Could not save sidebar change");
    },
    onSettled: (_, error, change) => {
      setSidebar((current) => ({
        ...current,
        saved: error ? current.saved : updateSidebar(current.saved, change),
        pending: current.pending.filter((pending) => pending !== change),
      }));
    },
  });

  const changeGame: ChangeGame = (gameId, change) => saveSidebarChange({ gameId, change });

  return (
    <SidebarProvider>
      <WorkspaceSidebar {...{ games, projects, credits, canOrganize, changeGame, saveSidebarChange }} {...props} />
      <ConversationsContext.Provider value={{ games, projects, changeGame }}>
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
  changeGame,
  saveSidebarChange,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: SidebarGame[];
  projects: SidebarProject[];
  credits: bigint | null;
  canOrganize: boolean;
  changeGame: ChangeGame;
  saveSidebarChange: (change: ProjectSidebarChange) => Promise<void>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const { isMobile, setOpenMobile } = useSidebar();
  const setComposerFocus = useSetAtom(composerFocus);
  const { locale, messages } = useI18n();
  const { conversations, sidebar } = messages;
  const [searchOpen, setSearchOpen] = useState(false);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  function navigate(href: string) {
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` === href) return;
    startNavigation(() => router.push(href));
  }
  function openPage(href: string) {
    setComposerFocus(null);
    setOpenMobile(false);
    navigate(href);
  }
  const followLink =
    (href: string): NonNullable<React.ComponentProps<typeof Link>["onNavigate"]> =>
    (event) => {
      event.preventDefault();
      openPage(href);
    };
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
    if (unread) void changeGame(unread.id, { kind: "unread", value: false }).catch(() => {});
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

    document.addEventListener("keydown", handleSearch);
    return () => document.removeEventListener("keydown", handleSearch);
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
                className="pointer-coarse:min-h-11 pointer-coarse:pr-12!"
                render={
                  <ConversationLink
                    href={href}
                    onNavigate={followLink(href)}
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
              <GameMenu
                game={game}
                projects={sortedProjects}
                trigger={<SidebarMenuAction showOnHover />}
                onOrganize={changeGame}
              />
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
            onNavigate={followLink("/")}
            className="flex items-center gap-2 group-data-[collapsible=icon]:hidden"
          >
            <Image src="/logo.svg" alt="" width={22} height={22} className="size-5.5" />
            <span className="font-logo text-base">Gamebox</span>
          </Link>
          <ActionTooltip label={isMobile ? messages.close : sidebar.toggle} side="right">
            <SidebarTrigger
              aria-label={isMobile ? messages.close : sidebar.toggle}
              className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            />
          </ActionTooltip>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="pt-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={sidebar.newGame}
                  isActive={pathname === "/"}
                  render={<NewChatLink navigate={navigate} aria-current={pathname === "/" ? "page" : undefined} />}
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
              <ActionTooltip label={conversations.newProject}>
                <SidebarGroupAction aria-label={conversations.newProject} onClick={() => setProjectDialogOpen(true)}>
                  <PlusIcon />
                </SidebarGroupAction>
              </ActionTooltip>
              <SidebarGroupContent>
                <SidebarMenu>
                  {sortedProjects.map((project) => {
                    const rows = activeGames.filter(({ projectId }) => projectId === project.id);
                    const newChatLabel = conversations.newProjectChat.replace("{title}", () => project.title);
                    return (
                      <SidebarMenuItem key={project.id}>
                        <Collapsible defaultOpen>
                          <SidebarMenuButton
                            render={<CollapsibleTrigger />}
                            className="group/project pr-14! pointer-coarse:min-h-11 pointer-coarse:pr-24!"
                          >
                            <ChevronRightIcon className="size-3! text-muted-foreground group-data-panel-open/project:rotate-90 motion-safe:transition-transform" />
                            {project.pinned ? <PinIcon aria-hidden /> : <FolderIcon aria-hidden />}
                            <span>{project.title}</span>
                          </SidebarMenuButton>
                          <ActionTooltip label={newChatLabel}>
                            <SidebarMenuAction
                              showOnHover
                              className="right-7 pointer-coarse:right-12"
                              render={<NewChatLink projectId={project.id} navigate={navigate} />}
                              aria-label={newChatLabel}
                            >
                              <SquarePenIcon />
                            </SidebarMenuAction>
                          </ActionTooltip>
                          <ProjectMenu project={project} hasChats={rows.length > 0} onOrganize={saveSidebarChange} />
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
                  <ChevronRightIcon className="ml-auto size-3! group-data-panel-open/archive:rotate-90 motion-safe:transition-transform" />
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
                      onNavigate={followLink("/billing")}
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
                    onNavigate={followLink("/settings")}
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
      {navigating && (
        <div
          role="status"
          data-navigation-pending
          className="pointer-events-none fixed top-2 left-1/2 z-60 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-sm motion-safe:animate-in motion-safe:duration-100 motion-safe:fade-in-0"
        >
          <Spinner aria-hidden />
          {sidebar.openingPage}
        </div>
      )}
      <ConversationSearch
        games={games}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onSelect={(id) => {
          setSearchOpen(false);
          openPage(conversationHref({ gameId: id }));
        }}
      />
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

function ConversationLink({ eager, ...props }: React.ComponentProps<typeof Link> & { eager: boolean }) {
  const [hasIntent, setHasIntent] = useState(false);
  const warm = () => setHasIntent(true);

  return (
    <Link
      {...props}
      prefetch={props["aria-current"] === "page" ? false : eager || hasIntent ? true : "auto"}
      onMouseEnter={warm}
      onFocus={warm}
      onTouchStart={warm}
    />
  );
}
