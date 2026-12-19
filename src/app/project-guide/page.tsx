import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  BoxesIcon,
  CloudIcon,
  CpuIcon,
  DatabaseIcon,
  GlobeIcon,
  RadioIcon,
  ServerIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { GameboxLogo } from "@/components/gamebox-logo";
import { messages } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";

export async function generateMetadata() {
  const { projectGuide } = messages[await getLocale()];
  return { title: `${projectGuide.title} | Gamebox`, description: projectGuide.description };
}

export default async function ProjectGuidePage() {
  const { projectGuide: guide } = messages[await getLocale()];
  const services = [
    { name: guide.browserTitle, detail: guide.browser, icon: GlobeIcon, bounds: [30, 35, 240, 96] },
    { name: "Vercel Web", detail: guide.web, icon: ServerIcon, bounds: [363, 30, 274, 123] },
    { name: "Clerk", detail: guide.clerk, icon: ShieldCheckIcon, bounds: [750, 35, 220, 96] },
    {
      name: "Trigger.dev Development",
      detail: guide.dispatcher,
      code: "gamebox-vercel",
      icon: RadioIcon,
      bounds: [30, 216, 240, 116],
    },
    {
      name: guide.workerTitle,
      detail: guide.worker,
      code: "gamebox-trigger-dev.service",
      icon: CloudIcon,
      bounds: [363, 215, 274, 124],
    },
    { name: "Neon Postgres", detail: guide.neon, icon: DatabaseIcon, bounds: [750, 169, 220, 98] },
    { name: "Daytona", detail: guide.daytona, icon: BoxesIcon, bounds: [750, 318, 220, 98] },
    { name: guide.modelTitle, detail: guide.model, icon: CpuIcon, bounds: [363, 391, 274, 79] },
  ];

  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex min-h-12 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
          <Link href="/" className="flex min-h-9 items-center gap-2 rounded-md font-logo pointer-coarse:min-h-11">
            <GameboxLogo className="size-5" />
            Gamebox
          </Link>
          <Link
            href="/"
            className="flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
          >
            <ArrowLeftIcon aria-hidden className="size-4" /> {guide.workspace}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-9 pb-16 sm:px-8 sm:pt-12">
        <h1 className="text-3xl font-semibold tracking-tight">{guide.title}</h1>
        <p className="mt-2 max-w-prose leading-relaxed text-muted-foreground">{guide.description}</p>
        <nav aria-label={guide.title} className="mt-4 flex flex-wrap gap-x-5 text-sm text-muted-foreground">
          {[
            ["architecture", guide.architecture],
            ["memory", guide.memory],
            ["versions", guide.versions],
          ].map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="inline-flex min-h-8 items-center hover:text-foreground pointer-coarse:min-h-11"
            >
              {label}
            </a>
          ))}
        </nav>

        <section id="architecture" aria-labelledby="architecture-title" className="mt-8 scroll-mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h2 id="architecture-title" className="text-xl font-semibold">
              {guide.architecture}
            </h2>
            <a
              href="https://github.com/BlackishGreen33/Gamebox/blob/main/README.md#部署"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
            >
              {guide.deployment} <ArrowUpRightIcon aria-hidden className="size-4" />
            </a>
          </div>

          <figure aria-labelledby="architecture-title" className="overflow-hidden rounded-xl border bg-card">
            <div className="relative lg:h-[31.25rem]">
              <svg
                viewBox="0 0 1000 500"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="absolute inset-0 hidden size-full text-muted-foreground/60 lg:block"
              >
                <g fill="none" stroke="currentColor" strokeWidth="1.25">
                  <path d="M270 79H363 M150 131V216 M363 118H314V237H270 M270 271H363" />
                  <path d="M637 69H750 M637 128H695V356H750 M695 206H750 M637 268H695 M500 339V391" />
                  <path d="M30 86H15V486H860V416" strokeDasharray="5 5" />
                </g>
                <circle cx="695" cy="206" r="2.5" fill="currentColor" />
                <circle cx="695" cy="268" r="2.5" fill="currentColor" />
              </svg>
              <ul className="grid gap-2.5 p-3 sm:grid-cols-2 sm:p-4 lg:block lg:p-0">
                {services.map(({ name, detail, code, icon: Icon, bounds: [x, y, width, height] }) => (
                  <li
                    key={name}
                    style={
                      {
                        "--x": `${x / 10}%`,
                        "--y": `${y / 5}%`,
                        "--w": `${width / 10}%`,
                        "--h": `${height / 5}%`,
                      } as CSSProperties
                    }
                    className="rounded-lg border bg-background p-3 lg:absolute lg:top-(--y) lg:left-(--x) lg:min-h-(--h) lg:w-(--w)"
                  >
                    <div className="flex items-start gap-2 font-semibold">
                      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>{name}</span>
                    </div>
                    {code && <code className="mt-1 block text-xs text-muted-foreground">{code}</code>}
                    <p className="mt-1 text-sm leading-snug text-muted-foreground">{detail}</p>
                  </li>
                ))}
              </ul>
            </div>
            <figcaption className="grid gap-4 border-t px-4 py-4 text-sm leading-relaxed text-muted-foreground lg:grid-cols-3 lg:px-6">
              <p>{guide.stream}</p>
              <p>{guide.dataAccess}</p>
              <p>
                <span aria-hidden className="mr-2 hidden w-5 border-t border-dashed align-middle lg:inline-block" />
                {guide.previewLink}
              </p>
            </figcaption>
          </figure>
        </section>

        <div className="mt-9 grid gap-8 lg:grid-cols-2 lg:gap-10">
          <section id="memory" aria-labelledby="memory-title" className="scroll-mt-4 space-y-3">
            <h2 id="memory-title" className="text-xl font-semibold">
              {guide.memory}
            </h2>
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>{guide.draft}</p>
              <p>{guide.history}</p>
              <p>{guide.references}</p>
            </div>
          </section>
          <section id="versions" aria-labelledby="versions-title" className="scroll-mt-4 space-y-3">
            <h2 id="versions-title" className="text-xl font-semibold">
              {guide.versions}
            </h2>
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>{guide.play}</p>
              <p>{guide.shares}</p>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
