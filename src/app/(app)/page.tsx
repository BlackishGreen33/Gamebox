import { auth } from "@clerk/nextjs/server";
import Image from "next/image";

import { LanguageSelector } from "@/components/language-selector";
import { NewGameComposer } from "@/components/new-game-composer";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { getGameModelId } from "@/libs/games/models";
import { getI18n } from "@/libs/i18n/server";

export default async function Page() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });
  const { messages } = await getI18n();

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center gap-6 pt-12">
      <LanguageSelector className="absolute top-4 right-4" />
      <Empty className="flex-none">
        <EmptyHeader>
          <EmptyMedia>
            <Image src="/logo.svg" alt="" width={48} height={48} />
          </EmptyMedia>
          <EmptyTitle className="text-2xl">{messages.home.title}</EmptyTitle>
          <EmptyDescription>{messages.home.description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-2xl gap-6">
          <NewGameComposer modelId={getGameModelId()} />
        </EmptyContent>
      </Empty>
    </div>
  );
}
