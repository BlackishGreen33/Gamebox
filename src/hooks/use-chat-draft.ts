import { atom } from "jotai";
import { useMemo } from "react";

import type { GameMode } from "@/libs/games/chat-options";
import type { ConversationReference } from "@/libs/games/conversation-reference";

type ChatDraft = {
  prompt: string;
  mode?: GameMode;
  asset?: File;
  references: { reference: ConversationReference; title: string }[];
};

export const emptyChatDraft: ChatDraft = { prompt: "", references: [] };
const chatDrafts = atom(new Map<string, ChatDraft>());

export function appendDraftPrompt(prompt: string, addition: string) {
  if (!prompt.trim()) return addition;
  if (`\n\n${prompt}\n\n`.includes(`\n\n${addition}\n\n`)) return prompt;
  return `${prompt.trimEnd()}\n\n${addition}`;
}

export function useChatDraft(id: string) {
  return useMemo(
    () =>
      atom(
        (get) => get(chatDrafts).get(id) ?? emptyChatDraft,
        (get, set, update: (draft: ChatDraft) => ChatDraft) => {
          const drafts = get(chatDrafts);
          const current = drafts.get(id) ?? emptyChatDraft;
          const next = update(current);
          if (next === current) return;
          const updated = new Map(drafts);
          if (next.prompt || next.mode || next.asset || next.references.length) updated.set(id, next);
          else updated.delete(id);
          set(chatDrafts, updated);
        },
      ),
    [id],
  );
}
