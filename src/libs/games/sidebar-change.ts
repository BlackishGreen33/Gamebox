export type GameChange =
  | { kind: "pin"; value: boolean }
  | { kind: "unread"; value: boolean }
  | { kind: "archive"; value: boolean }
  | { kind: "project"; value: string | null };

export type ProjectSidebarChange = { kind: "pin"; id: string; value: boolean } | { kind: "archive"; id: string };

export type SidebarChange = { gameId: string; change: GameChange } | ProjectSidebarChange;
