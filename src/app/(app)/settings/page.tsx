import { auth } from "@clerk/nextjs/server";

import { getGameModelId } from "@/libs/games/models";

import { SettingsView } from "./settings-view";

export default async function SettingsPage() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });

  return (
    <SettingsView
      modelId={getGameModelId()}
      blenderConfigured={Boolean(process.env.DAYTONA_BLENDER_SNAPSHOT?.trim())}
    />
  );
}
