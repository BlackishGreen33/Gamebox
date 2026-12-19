"use client";

import { useMutation } from "@tanstack/react-query";
import { atom, useAtom, useSetAtom } from "jotai";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  ChevronRightIcon,
  CoinsIcon,
  FolderIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type RefObject,
  Suspense,
  use,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import { persistSidebarChange } from "@/client/http";
import { GameboxLogo } from "@/components/gamebox-logo";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ActionTooltip } from "@/components/ui/tooltip";
import {
  ConversationSearch,
  conversationSearchId,
  DrawerConversationSearch,
} from "@/components/workspace/conversation-search";
import { GameMenu } from "@/components/workspace/game-menu";
import { NameDialog } from "@/components/workspace/name-dialog";
import { ProjectMenu } from "@/components/workspace/project-menu";
import { useI18n } from "@/i18n/context";
import { formatCredits } from "@/libs/billing/format";
import { conversationHref } from "@/libs/games/conversation-reference";
import type { GameChange, ProjectSidebarChange, SidebarChange } from "@/libs/games/sidebar-change";
import { organizeProject } from "@/libs/games/workspace-actions";
import type { SidebarGame, SidebarProject } from "@/types/sidebar";
import { cn } from "@/utils/cn";

type SidebarData = { games: SidebarGame[]; projects: SidebarProject[] };
type ChangeGame = (gameId: string, change: GameChange) => Promise<void>;
type Navigate = (href: string) => void;

const ConversationsContext = createContext<{
  data: Promise<SidebarData>;
  changeGame: ChangeGame;
} | null>(null);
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

function useConversations() {
  const context = useContext(ConversationsContext);
  if (!context) throw new Error("Conversations must be used within AppSidebar");

  return { ...use(context.data), changeGame: context.changeGame };
}

export function useSidebarProject(projectId: string) {
  const context = useContext(ConversationsContext);
  if (!context) return;
  return use(context.data).projects.find(({ id }) => id === projectId);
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
  const href = projectId ? `/?project=${projectId}` : "/";

  return (
    <WorkspaceLink
      {...props}
      href={href}
      prefetchOnIntent={pathname !== "/"}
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
  return (
    <Suspense fallback={<Skeleton className="size-7 motion-reduce:animate-none" />}>
      <LoadedHeaderGameMenu gameId={gameId} />
    </Suspense>
  );
}

function LoadedHeaderGameMenu({ gameId }: { gameId: string }) {
  const { games, projects, changeGame } = useConversations();
  const game = games.find(({ id }) => id === gameId);
  return game ? <GameMenu game={game} projects={projects} onOrganize={changeGame} /> : null;
}

export function MobileSidebarTrigger({ className }: { className?: string }) {
  const { messages } = useI18n();
  return (
    <ActionTooltip label={messages.sidebar.toggle}>
      <SidebarTrigger aria-label={messages.sidebar.toggle} className={cn("size-11 shrink-0 md:hidden", className)} />
    </ActionTooltip>
  );
}

export function AppSidebar({
  children,
  games,
  projects,
  credits,
  canOrganize,
  defaultOpen,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  games: Promise<SidebarGame[]>;
  projects: Promise<SidebarProject[]>;
  credits?: Promise<bigint | null>;
  canOrganize: boolean;
  defaultOpen: boolean;
}) {
  const [sidebar, setSidebar] = useState<{
    games: Promise<SidebarGame[]>;
    projects: Promise<SidebarProject[]>;
    saved: SidebarChange[];
    pending: SidebarChange[];
  }>({ games, projects, saved: [], pending: [] });
  if (sidebar.games !== games || sidebar.projects !== projects) {
    setSidebar({ ...sidebar, games, projects, saved: [] });
  }

  const { mutateAsync: saveSidebarChange } = useMutation({
    // Project-wide archive also changes games, so all sidebar writes preserve click order.
    scope: { id: "sidebar" },
    networkMode: "always",
    onMutate: (change: SidebarChange) => {
      setSidebar((current) => ({ ...current, pending: [...current.pending, change] }));
    },
    mutationFn: persistSidebarChange,
    onSettled: (_, error, change) => {
      setSidebar((current) => ({
        ...current,
        saved: error ? current.saved : [...current.saved, change],
        pending: current.pending.filter((pending) => pending !== change),
      }));
    },
  });

  const { pending, saved } = sidebar;
  const data = useMemo(
    () =>
      Promise.all([games, projects]).then(([savedGames, savedProjects]) =>
        pending.reduce(updateSidebar, saved.reduce(updateSidebar, { games: savedGames, projects: savedProjects })),
      ),
    [games, projects, pending, saved],
  );
  const changeGame: ChangeGame = (gameId, change) => saveSidebarChange({ gameId, change });

  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <ConversationsContext.Provider value={{ data, changeGame }}>
        <WorkspaceSidebar {...{ data, credits, canOrganize, saveSidebarChange }} {...props} />
        <SidebarInset className="min-w-0">{children}</SidebarInset>
      </ConversationsContext.Provider>
    </SidebarProvider>
  );
}

function LoadingConversations() {
  return (
    <SidebarGroup aria-busy="true" className="gap-3 px-4 group-data-[collapsible=icon]:hidden">
      <Skeleton className="h-4 w-2/3 bg-sidebar-accent motion-reduce:animate-none" />
      <Skeleton className="h-4 w-1/2 bg-sidebar-accent motion-reduce:animate-none" />
      <Skeleton className="h-4 w-3/4 bg-sidebar-accent motion-reduce:animate-none" />
    </SidebarGroup>
  );
}

function CreditBadge({ credits }: { credits: Promise<bigint | null> }) {
  const { locale } = useI18n();
  const balance = use(credits);
  return balance === null ? null : <SidebarMenuBadge>{formatCredits(balance, locale)}</SidebarMenuBadge>;
}

function MarkConversationRead() {
  const { games, changeGame } = useConversations();
  const pathname = usePathname();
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

  return null;
}

function ConversationGroups({
  canOrganize,
  followLink,
  navigate,
  onNewProject,
  saveSidebarChange,
}: {
  canOrganize: boolean;
  followLink: (href: string) => NonNullable<React.ComponentProps<typeof Link>["onNavigate"]>;
  navigate: Navigate;
  onNewProject: () => void;
  saveSidebarChange: (change: ProjectSidebarChange) => Promise<void>;
}) {
  const { games, projects, changeGame } = useConversations();
  const pathname = usePathname();
  const {
    messages: { conversations, sidebar },
  } = useI18n();
  const activeGames = games.filter(({ archived }) => !archived);
  const pinnedGames = activeGames.filter(({ pinned }) => pinned);
  const archivedGames = games.filter(({ archived }) => archived);
  const unfiledGames = activeGames.filter(({ projectId, pinned }) => !projectId && !pinned);
  const sortedProjects = projects.toSorted((a, b) => Number(b.pinned) - Number(a.pinned));

  function renderRows(rows: SidebarGame[]) {
    return (
      <SidebarMenu>
        {rows.map((game) => {
          const href = conversationHref({ gameId: game.id });
          return (
            <SidebarMenuItem key={game.id}>
              <SidebarMenuButton
                isActive={pathname === href}
                className="pr-9! pointer-coarse:min-h-11 pointer-coarse:pr-12!"
                render={
                  <WorkspaceLink
                    href={href}
                    onNavigate={followLink(href)}
                    aria-current={pathname === href ? "page" : undefined}
                  />
                }
              >
                {game.unread && (
                  <span
                    role="img"
                    aria-label={conversations.unread}
                    className="size-1.5 shrink-0 rounded-full bg-sidebar-primary"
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
            <SidebarGroupAction aria-label={conversations.newProject} onClick={onNewProject}>
              <PlusIcon />
            </SidebarGroupAction>
          </ActionTooltip>
          <SidebarGroupContent>
            <SidebarMenu>
              {sortedProjects.map((project) => {
                const rows = activeGames.filter(({ projectId }) => projectId === project.id);
                const newChatLabel = conversations.newProjectChat.replace("{title}", () => project.title);
                return (
                  <li key={project.id}>
                    <Collapsible defaultOpen>
                      <div className="group/menu-item relative">
                        <SidebarMenuButton
                          render={<CollapsibleTrigger />}
                          variant="quiet"
                          className="group/project pr-16! pointer-coarse:min-h-11 pointer-coarse:pr-24!"
                        >
                          <ChevronRightIcon className="size-3! text-sidebar-foreground/85 group-data-panel-open/project:rotate-90 motion-safe:transition-transform" />
                          {project.pinned ? <PinIcon aria-hidden /> : <FolderIcon aria-hidden />}
                          <span>{project.title}</span>
                        </SidebarMenuButton>
                        <ActionTooltip label={newChatLabel}>
                          <SidebarMenuAction
                            showOnHover
                            className="right-7.5 pointer-coarse:right-11.5"
                            render={<NewChatLink projectId={project.id} navigate={navigate} />}
                            aria-label={newChatLabel}
                          >
                            <SquarePenIcon />
                          </SidebarMenuAction>
                        </ActionTooltip>
                        <ProjectMenu project={project} hasChats={rows.length > 0} onOrganize={saveSidebarChange} />
                      </div>
                      <CollapsibleContent className="ml-3 border-l border-sidebar-border pl-2">
                        {renderRows(rows)}
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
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
    </>
  );
}

function WorkspaceSidebar({
  data,
  credits,
  canOrganize,
  saveSidebarChange,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  data: Promise<SidebarData>;
  credits?: Promise<bigint | null>;
  canOrganize: boolean;
  saveSidebarChange: (change: ProjectSidebarChange) => Promise<void>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const setComposerFocus = useSetAtom(composerFocus);
  const { messages } = useI18n();
  const { conversations, sidebar } = messages;
  const searchDialog = useRef<HTMLDialogElement>(null);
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
  const searchInDrawer = isMobile && openMobile;
  const selectConversation = (id: string) => openPage(conversationHref({ gameId: id }));
  const searchButton = (
    <SidebarMenuButton
      tooltip={sidebar.search}
      type="button"
      aria-keyshortcuts="Control+K Meta+K"
      className="pointer-coarse:min-h-11"
      {...(!isMobile && {
        "aria-haspopup": "dialog" as const,
        "aria-controls": conversationSearchId,
        command: "show-modal",
        commandfor: conversationSearchId,
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
          event.preventDefault();
          searchDialog.current?.showModal();
        },
      })}
    >
      <SearchIcon />
      <span>{sidebar.search}</span>
    </SidebarMenuButton>
  );

  return (
    <>
      <Sidebar collapsible="icon" mobileTitle={sidebar.title} mobileDescription={sidebar.description} {...props}>
        <SidebarHeader className="h-12 flex-row items-center justify-between border-b border-sidebar-border px-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2 pointer-coarse:h-14">
          <WorkspaceLink
            href="/"
            prefetchOnIntent={pathname !== "/"}
            onNavigate={followLink("/")}
            className="flex min-h-8 items-center gap-2 rounded-md px-1 group-data-[collapsible=icon]:hidden focus-visible:outline-2 focus-visible:outline-sidebar-ring pointer-coarse:min-h-11"
          >
            <GameboxLogo className="size-5" />
            <span className="font-logo text-base">Gamebox</span>
          </WorkspaceLink>
          <ActionTooltip label={isMobile ? messages.close : sidebar.toggle} side="right">
            <SidebarTrigger
              aria-label={isMobile ? messages.close : sidebar.toggle}
              className="size-7 rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:border-sidebar-ring focus-visible:ring-sidebar-ring aria-expanded:hover:bg-sidebar-accent aria-expanded:hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent pointer-coarse:size-11"
            />
          </ActionTooltip>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={sidebar.newGame}
                  render={<NewChatLink navigate={navigate} />}
                  className="pointer-coarse:min-h-11"
                >
                  <SquarePenIcon />
                  <span>{sidebar.newGame}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                {isMobile ? (
                  <DrawerConversationSearch
                    active={searchInDrawer}
                    data={data}
                    onSelect={selectConversation}
                    trigger={searchButton}
                  />
                ) : (
                  searchButton
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <Suspense fallback={<LoadingConversations />}>
            <ConversationGroups
              {...{ canOrganize, followLink, navigate, saveSidebarChange }}
              onNewProject={() => setProjectDialogOpen(true)}
            />
          </Suspense>
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={messages.projectGuide.title}
                render={<a href="/project-guide" target="_blank" rel="noreferrer" />}
                aria-label={`${messages.projectGuide.title} (${conversations.openInTab})`}
                className="pointer-coarse:min-h-11"
              >
                <BookOpenIcon aria-hidden />
                <ArrowUpRightIcon
                  aria-hidden
                  className="order-last ml-auto size-3! opacity-60 group-data-[collapsible=icon]:hidden"
                />
                <span>{messages.projectGuide.title}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {credits && (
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
                <Suspense
                  fallback={
                    <SidebarMenuBadge>
                      <Skeleton className="h-3 w-9 motion-reduce:animate-none" />
                    </SidebarMenuBadge>
                  }
                >
                  <CreditBadge credits={credits} />
                </Suspense>
              </SidebarMenuItem>
            )}
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={messages.settings.title}
                isActive={pathname === "/settings"}
                render={
                  <WorkspaceLink
                    href="/settings"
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
      <Suspense fallback={null}>
        <MarkConversationRead />
      </Suspense>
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
      {!searchInDrawer && <ConversationSearch data={data} dialogRef={searchDialog} onSelect={selectConversation} />}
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

function WorkspaceLink({
  prefetchOnIntent = true,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "prefetch"> & { prefetchOnIntent?: boolean }) {
  const [hasIntent, setHasIntent] = useState(false);
  const canPrefetch = prefetchOnIntent && props["aria-current"] !== "page";
  const warm = () => {
    if (canPrefetch) setHasIntent(true);
  };

  return <Link {...props} prefetch={canPrefetch && hasIntent} onMouseEnter={warm} onFocus={warm} onTouchStart={warm} />;
}
