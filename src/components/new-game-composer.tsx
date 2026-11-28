"use client";

import { atom, useAtom } from "jotai";
import { useState, useTransition } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { Button } from "@/components/ui/button";
import { createGame } from "@/libs/games/actions";
import { suggestions } from "@/libs/games/suggestions";
import { useI18n } from "@/libs/i18n/context";

export function NewGameComposer({ modelId }: { modelId?: string }) {
  const { messages } = useI18n();
  const [promptAtom] = useState(() => atom(""));
  const [prompt, setPrompt] = useAtom(promptAtom);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(value: string) {
    startTransition(async () => {
      await createGame(value);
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
    <>
      <ChatComposer
        value={prompt}
        onValueChange={setPrompt}
        onSubmit={handleSubmit}
        modelId={modelId}
        disabled={isPending}
      />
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
    </>
  );
}
