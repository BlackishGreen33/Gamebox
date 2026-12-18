import { usePathname, useSearchParams } from "next/navigation";
import { createRoot } from "react-dom/client";

import { WorkspaceProviders } from "@/app/(app)/workspace-providers";
import { GameChat } from "@/components/chat/game-chat";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppSidebar } from "@/components/workspace/app-sidebar";
import { NewGameComposer } from "@/components/workspace/new-game-composer";
import { I18nContext } from "@/i18n/context";
import { messages } from "@/i18n/messages";
import type { SidebarProject } from "@/types/sidebar";

import { coast, type FixtureOptions, forest, gameId, games } from "./data";

declare global {
  interface Window {
    gameboxFixture: FixtureOptions;
    gameboxLogs: unknown[][];
  }
}

function Workspace() {
  const path = usePathname();
  const search = useSearchParams();
  const hasWorkspace = !window.gameboxFixture.onboarding || search.has("workspace");
  const game = games.find(({ id }) => path === `/games/${id}`);
  return (
    <WorkspaceProviders key={String(hasWorkspace)}>
      <AppSidebar
        games={gamesData}
        projects={projectData}
        canOrganize={hasWorkspace}
        defaultOpen={window.gameboxFixture.sidebarOpen ?? true}
      >
        {game ? (
          <GameChat
            key={game.id}
            gameId={game.id}
            title={game.title}
            credits={window.gameboxFixture.credits === "empty" ? 0n : null}
            forkedFromId={null}
            initialMessages={game.id === gameId ? (window.gameboxFixture.messages ?? []) : []}
            hasPreview={game.id === gameId && Boolean(window.gameboxFixture.hasPreview)}
          />
        ) : (
          <NewGameComposer userId="fixture-user" hasWorkspace={hasWorkspace} />
        )}
      </AppSidebar>
    </WorkspaceProviders>
  );
}

const gamesData = Promise.resolve(games);
const projectData = Promise.resolve<SidebarProject[]>([
  { id: forest, title: "森林", pinned: false },
  { id: coast, title: "海岸", pinned: false },
]);

if (typeof document !== "undefined") {
  const locale = window.gameboxFixture.locale ?? "en-US";
  document.documentElement.lang = locale;
  createRoot(document.getElementById("root")!).render(
    <I18nContext.Provider value={{ locale, messages: messages[locale], setLocale: () => {} }}>
      <TooltipProvider>
        <Workspace />
      </TooltipProvider>
    </I18nContext.Provider>,
  );
}
