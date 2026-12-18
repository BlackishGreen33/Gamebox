import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";

import { ChatMarkdown } from "@/components/chat/chat-markdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import { messages } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import type { ConversationLine } from "@/libs/games/conversation";
import { ensureGoResponse, goWeb } from "@/libs/go-web";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SharedConversation({ params }: PageProps<"/share/[id]">) {
  await connection();
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const [response, locale] = await Promise.all([
    goWeb(`/api/conversation-shares/${id}`, undefined, "public"),
    getLocale(),
  ]);
  if (response.status === 404) notFound();
  await ensureGoResponse(response);
  const share = (await response.json()) as { title: string; transcript: ConversationLine[] };
  const copy = messages[locale];

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-8">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{copy.conversations.sharedHeading}</p>
        <h1 className="font-heading text-2xl font-semibold wrap-break-word sm:text-3xl">{share.title}</h1>
      </header>
      {share.transcript.map(({ role, text }, index) => (
        <Message key={index} align={role === "user" ? "end" : "start"}>
          <MessageContent>
            <MessageHeader>{role === "user" ? copy.conversations.player : "Gamebox"}</MessageHeader>
            <Bubble variant={role === "user" ? "secondary" : "ghost"} align={role === "user" ? "end" : "start"}>
              <BubbleContent>
                {role === "assistant" ? <ChatMarkdown text={text} /> : <p className="whitespace-pre-wrap">{text}</p>}
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      ))}
    </main>
  );
}
