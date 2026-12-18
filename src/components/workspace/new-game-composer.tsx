"use client";

import { OrganizationSwitcher } from "@clerk/nextjs";
import { useAtom } from "jotai";
import { FolderIcon } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useTransition } from "react";

import { appendDraftPrompt, useChatDraft } from "@/client/hooks/use-chat-draft";
import { useDefaultChatMode } from "@/client/hooks/use-chat-mode";
import { ChatComposer } from "@/components/chat/chat-composer";
import { GameboxLogo } from "@/components/gamebox-logo";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { MobileSidebarTrigger, useNewChatFocus, useSidebarProject } from "@/components/workspace/app-sidebar";
import { useI18n } from "@/i18n/context";
import { createGame } from "@/libs/games/actions";
import { type GameMode, gameModes } from "@/libs/games/chat-options";
import type { ConversationReference } from "@/libs/games/conversation-reference";
import { suggestions } from "@/libs/games/suggestions";
import type { SidebarProject } from "@/types/sidebar";

type WorkspaceAccess = { userId: string; hasWorkspace: boolean };

export function NewGameComposer(workspace: WorkspaceAccess) {
  const projectId = useSearchParams().get("project");
  const { messages } = useI18n();
  return (
    <div className="relative flex min-h-svh items-center justify-center px-4 pt-16 pb-10 sm:px-8 md:pb-28">
      <MobileSidebarTrigger className="absolute top-2 left-3" />
      <div className="flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <GameboxLogo className="mb-1 size-12" />
          <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">{messages.home.title}</h1>
        </div>
        {projectId && workspace.hasWorkspace ? (
          <Suspense fallback={<Skeleton aria-busy="true" className="h-32 motion-reduce:animate-none" />}>
            <ProjectGameForm {...workspace} projectId={projectId} />
          </Suspense>
        ) : (
          <NewGameForm {...workspace} />
        )}
      </div>
    </div>
  );
}

function ProjectGameForm({ projectId, ...workspace }: WorkspaceAccess & { projectId: string }) {
  const project = useSidebarProject(projectId);
  return <NewGameForm key={project?.id} {...workspace} project={project} />;
}

function NewGameForm({ hasWorkspace, userId, project }: WorkspaceAccess & { project?: SidebarProject }) {
  const { messages } = useI18n();
  const draftId = `new:${project?.id ?? ""}`;
  const [draft, setDraft] = useAtom(useChatDraft(draftId));
  const [defaultMode] = useDefaultChatMode();
  const effectiveMode = draft.mode ?? defaultMode;
  const onboardingDraftKey = "gamebox:workspace-draft:" + userId;
  const onboardingModeKey = onboardingDraftKey + ":mode";
  const [error, setError] = useState<Extract<Awaited<ReturnType<typeof createGame>>, string>>();
  const [pending, setPending] = useState(false);
  const [opening, startOpening] = useTransition();
  const router = useRouter();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useNewChatFocus(project?.id ?? null, inputRef);

  useEffect(() => {
    if (project) return;
    try {
      const prompt = sessionStorage.getItem(onboardingDraftKey);
      const storedMode = sessionStorage.getItem(onboardingModeKey);
      const mode = gameModes.find((value) => value === storedMode);
      if (!prompt && !mode) return;
      setDraft((current) => ({ ...current, prompt: current.prompt || prompt || "", mode: current.mode ?? mode }));
      if (hasWorkspace) {
        sessionStorage.removeItem(onboardingDraftKey);
        sessionStorage.removeItem(onboardingModeKey);
      }
    } catch {
      // Browser storage can be disabled. The composer still accepts a draft.
    }
  }, [hasWorkspace, onboardingDraftKey, onboardingModeKey, project, setDraft]);

  function updatePrompt(prompt: string) {
    setDraft((current) => ({ ...current, prompt }));
    if (hasWorkspace) return;
    try {
      if (prompt) sessionStorage.setItem(onboardingDraftKey, prompt);
      else sessionStorage.removeItem(onboardingDraftKey);
    } catch {
      // The prompt is still in the current composer's draft.
    }
  }

  function switchToBuild() {
    setDraft((current) => ({ ...current, mode: "build" }));
    if (!hasWorkspace) {
      try {
        sessionStorage.setItem(onboardingModeKey, "build");
      } catch {
        // The mode is still set on the temporary draft.
      }
    }
    inputRef.current?.focus();
  }

  const showBuildHint =
    effectiveMode === "chat" &&
    suggestions.some(({ id }) => appendDraftPrompt(draft.prompt, messages.suggestions[id].prompt) === draft.prompt);

  async function handleSubmit(
    value: string,
    mode: GameMode,
    attachment: FormData | undefined,
    references: ConversationReference[],
    onDelivered: () => void,
  ) {
    setError(undefined);
    setPending(true);
    try {
      const result = await createGame(value, mode, attachment, {
        projectId: project?.id,
        references: references.length ? references : undefined,
      });
      if (typeof result === "string") {
        setError(result);
        return;
      }
      onDelivered();
      startOpening(() => router.push(`/games/${result.id}`));
    } catch (cause) {
      unstable_rethrow(cause);
      setError("createFailed");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {project && (
        <p className="-mt-3 flex max-w-full items-center justify-center gap-1.5 text-sm text-muted-foreground">
          <FolderIcon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{project.title}</span>
        </p>
      )}
      <div>
        {hasWorkspace ? (
          <ChatComposer
            draftId={draftId}
            inputRef={inputRef}
            onSubmit={handleSubmit}
            pendingLabel={messages.home.creating}
            disabled={opening}
          />
        ) : (
          <InputGroup className="rounded-2xl bg-card shadow-xs dark:bg-card">
            <InputGroupTextarea
              ref={inputRef}
              name="prompt"
              aria-label={messages.chat.input}
              aria-describedby="workspace-draft-hint"
              placeholder={messages.home.prompt}
              rows={1}
              value={draft.prompt}
              onChange={(event) => updatePrompt(event.target.value)}
              className="field-sizing-content max-h-44 min-h-14 px-4 pt-3.5 text-sm"
            />
            <InputGroupAddon align="block-end" className="flex-wrap justify-between gap-x-3 px-4">
              <p id="workspace-draft-hint">{messages.home.chooseWorkspace}</p>
              <OrganizationSwitcher hidePersonal afterCreateOrganizationUrl="/" afterSelectOrganizationUrl="/" />
            </InputGroupAddon>
          </InputGroup>
        )}
        {opening && (
          <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner aria-hidden />
            {messages.home.creating}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error === "createFailed" || error === "organizationRequired"
              ? messages.home[error]
              : error === "projectUnavailable" || error === "referenceUnavailable"
                ? messages.conversations[error]
                : messages.composer[error]}
            {error === "organizationRequired" && (
              <>
                {" "}
                <Link href="/settings" className="underline underline-offset-4">
                  {messages.settings.title}
                </Link>
              </>
            )}
          </p>
        )}
      </div>
      {showBuildHint && (
        <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted-foreground">
          <p role="status">{messages.home.exampleAskHint}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="pointer-coarse:min-h-11"
            disabled={pending || opening}
            onClick={switchToBuild}
          >
            {messages.home.exampleSwitchToBuild}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2" aria-label={messages.home.examples} role="group">
        {suggestions.map(({ id, icon: Icon }) => {
          const { label, prompt: suggestionPrompt } = messages.suggestions[id];
          return (
            <Button
              key={id}
              variant="outline"
              size="sm"
              className="rounded-lg bg-transparent font-normal text-muted-foreground pointer-coarse:min-h-11"
              disabled={pending || opening}
              onClick={() => {
                updatePrompt(appendDraftPrompt(draft.prompt, suggestionPrompt));
                setError(undefined);
                inputRef.current?.focus();
              }}
            >
              <Icon />
              {label}
            </Button>
          );
        })}
      </div>
    </>
  );
}
