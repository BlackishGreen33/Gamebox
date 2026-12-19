import { ArrowLeftIcon, ArrowUpRightIcon, BotIcon, BoxIcon, BrainIcon } from "lucide-react";
import Link from "next/link";

import { GameboxLogo } from "@/components/gamebox-logo";
import { messages } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";

import { Architecture } from "./architecture";

export async function generateMetadata() {
  const locale = await getLocale();
  const { title, description } = messages[locale].projectGuide;
  return { title: locale === "en-US" ? title : `${title} | Gamebox`, description };
}

export default async function ProjectGuidePage() {
  const { projectGuide: guide } = messages[await getLocale()];
  const sections = [
    {
      id: "agent",
      title: guide.agent,
      icon: BotIcon,
      link: guide.tabAgent,
      items: [
        [guide.modes, guide.modesBody],
        [guide.editing, guide.editingBody],
        [guide.sequence, guide.sequenceBody],
      ],
    },
    {
      id: "memory",
      title: guide.memory,
      icon: BrainIcon,
      link: guide.tabMemory,
      items: [
        [guide.short, guide.shortBody],
        [guide.long, guide.longBody],
        [guide.references, guide.referencesBody],
      ],
    },
    {
      id: "sandbox",
      title: guide.sandbox,
      icon: BoxIcon,
      link: guide.tabSandbox,
      items: [
        [guide.isolation, guide.isolationBody],
        [guide.checkpoint, guide.checkpointBody],
        [guide.versions, guide.shares, "versions"],
      ],
    },
  ];

  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex min-h-14 max-w-[1136px] flex-wrap items-center justify-between gap-x-3 px-4 text-sm sm:px-7">
          <div className="flex items-center gap-3">
            <Link href="/" prefetch={false} className="flex min-h-11 items-center gap-2 font-logo text-base">
              <GameboxLogo className="size-5" /> Gamebox
            </Link>
            <h1 className="border-l pl-3 text-muted-foreground">{guide.title}</h1>
          </div>
          <nav
            aria-label={guide.title}
            className="flex items-center gap-x-5 max-md:order-last max-md:w-full max-md:justify-between max-sm:flex-wrap max-sm:gap-x-2"
          >
            {[["architecture", guide.tabArchitecture], ...sections.map(({ id, link }) => [id, link])].map(
              ([id, label]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  className="flex min-h-11 items-center text-muted-foreground hover:text-foreground"
                >
                  {label}
                </a>
              ),
            )}
          </nav>
          <Link
            href="/"
            prefetch={false}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon aria-hidden className="size-4" />{" "}
            <span className="max-[409px]:sr-only md:max-[930px]:sr-only">{guide.workspace}</span>
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[1136px] px-4 pt-5 pb-12 sm:px-7 sm:pt-8">
        <Architecture guide={guide} />
        <section aria-labelledby="highlights" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="highlights" className="text-xl font-semibold tracking-tight">
              {guide.highlights}
            </h2>
            <a
              href="https://github.com/BlackishGreen33/Gamebox/blob/main/README.md#部署"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {guide.deployment} <ArrowUpRightIcon aria-hidden className="size-4" />
            </a>
          </div>
          <div className="mt-3 grid gap-6 border-y py-6 md:grid-cols-3 md:gap-0 md:divide-x">
            {sections.map(({ id, title, icon: Icon, items }) => (
              <section
                key={id}
                id={id}
                className="scroll-mt-6 space-y-3 text-sm leading-[1.7] md:px-6 md:first:pl-0 md:last:pr-0"
              >
                <h3 className="flex items-center gap-2 text-base font-semibold">
                  <Icon size={19} aria-hidden className="shrink-0 text-primary" />
                  {title}
                </h3>
                <dl className="space-y-3">
                  {items.map(([label, detail, anchor]) => (
                    <div key={label} id={anchor}>
                      <dt className="font-medium">{label}</dt>
                      <dd className="mt-0.5 text-muted-foreground">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
