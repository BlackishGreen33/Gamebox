"use client";

import { atom, useAtom } from "jotai";
import Image from "next/image";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
import { ChatComposer } from "@/components/chat-composer";
import { LanguageSelector } from "@/components/language-selector";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { createGame } from "@/libs/games/actions";
import { suggestions } from "@/libs/games/suggestions";
import { useI18n } from "@/libs/i18n/context";

export function NewGameComposer({ modelId }: { modelId?: string }) {
  const { messages } = useI18n();
  const [promptAtom] = useState(() => atom(""));
  const [prompt, setPrompt] = useAtom(promptAtom);
  const [error, setError] = useState<"organizationRequired" | "createFailed">();
  const [isPending, startTransition] = useTransition();

  function handleSubmit(value: string) {
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await createGame(value);
        if (result) setError(result);
      } catch (cause) {
        unstable_rethrow(cause);
        setError("createFailed");
      }
    });
  }

  function handleSuggestion(suggestionPrompt: string) {
    // Into the box as well as into the action: on the happy path the redirect
    // means nobody sees it, but if the create fails the player is left looking
    // at the prompt that failed rather than an empty composer — the same
    // bargain the typed path already makes.
    setPrompt(suggestionPrompt);
    handleSubmit(suggestionPrompt);
  }

  return (
    <div className="relative flex min-h-svh items-center justify-center px-4 pt-16 pb-6">
      <div className="absolute inset-x-4 top-3 flex items-center justify-between">
        <MobileSidebarTrigger />
        <LanguageSelector className="ml-auto" />
      </div>
      <Empty className="w-full flex-none border-0 px-0">
        <EmptyHeader>
          <EmptyMedia>
            <Image src="/logo.svg" alt="" width={48} height={48} />
          </EmptyMedia>
          <EmptyTitle className="text-2xl">{messages.home.title}</EmptyTitle>
          <EmptyDescription>{messages.home.description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-2xl gap-5">
          <ChatComposer
            value={prompt}
            onValueChange={setPrompt}
            onSubmit={handleSubmit}
            modelId={modelId}
            disabled={isPending}
          />
          {isPending && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner aria-hidden="true" />
              {messages.home.creating}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {messages.home[error]}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {suggestions.map(({ id, icon: Icon }) => {
              const { label, prompt: suggestionPrompt } = messages.suggestions[id];

              return (
                <Button
                  key={id}
                  variant="outline"
                  size="sm"
                  className="rounded-full font-normal text-muted-foreground"
                  disabled={isPending}
                  onClick={() => handleSuggestion(suggestionPrompt)}
                >
                  <Icon />
                  {label}
                </Button>
              );
            })}
          </div>
        </EmptyContent>
      </Empty>
    </div>
  );
}
