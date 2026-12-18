export type SidebarGame = {
  id: string;
  title: string;
  projectId: string | null;
  archived: boolean;
  pinned: boolean;
  unread: boolean;
};

export type SidebarProject = {
  id: string;
  title: string;
  pinned: boolean;
};
