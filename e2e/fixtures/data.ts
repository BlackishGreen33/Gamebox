import type { UIMessage } from "ai";

import type { SidebarGame } from "@/libs/games/queries";
import type { Locale } from "@/libs/i18n/locales";

export const forest = "00000000-0000-4000-8000-000000000010";
export const coast = "00000000-0000-4000-8000-000000000020";
export const gameId = "00000000-0000-4000-8000-000000000001";
export const otherId = "00000000-0000-4000-8000-000000000002";
const thirdId = "00000000-0000-4000-8000-000000000003";

export const games: SidebarGame[] = [
  { id: gameId, title: "你好", projectId: forest, archived: false, pinned: false, unread: false },
  { id: otherId, title: "你好", projectId: null, archived: false, pinned: false, unread: false },
  {
    id: thirdId,
    title: "一段很長的對話標題，從森林沿著松果走到燈塔，最後沿著海岸回到村子裡的遊戲",
    projectId: coast,
    archived: true,
    pinned: false,
    unread: false,
  },
];

export type FixtureOptions = {
  messages?: UIMessage[];
  hasPreview?: boolean;
  credits?: "empty";
  locale?: Locale;
  onboarding?: boolean;
  sidebarOpen?: boolean;
};
