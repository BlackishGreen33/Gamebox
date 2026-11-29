"use client";

import { useAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";

import { type GameMode, gameModes } from "@/libs/games/chat-options";

const defaultMode = atomWithStorage<GameMode>("gamebox:chat-mode", "auto");

export function useDefaultChatMode() {
  const [mode, setMode] = useAtom(defaultMode);
  return [gameModes.includes(mode) ? mode : "auto", setMode] as const;
}
