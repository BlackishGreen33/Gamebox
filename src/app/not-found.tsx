"use client";

import Link from "next/link";

import { LanguageSelector } from "@/components/language-selector";
import { useI18n } from "@/libs/i18n/context";

export default function NotFound() {
  const { messages } = useI18n();

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center gap-3 p-6">
      <LanguageSelector className="absolute top-4 right-4" />
      <h1 className="font-heading text-2xl font-semibold">{messages.notFound.title}</h1>
      <Link href="/" className="text-sm underline underline-offset-4">
        {messages.notFound.home}
      </Link>
    </div>
  );
}
