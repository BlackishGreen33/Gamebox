"use client";

import { PricingTable } from "@clerk/nextjs";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
import { LanguageSelector } from "@/components/language-selector";
import { formatCredits } from "@/libs/billing/format";
import { useI18n } from "@/libs/i18n/context";

export function BillingView({ credits }: { credits: bigint | null }) {
  const { locale, messages } = useI18n();
  const { billing } = messages;

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <div className="flex items-center gap-1.5">
          <MobileSidebarTrigger />
          <h1 className="font-heading text-sm font-medium">{billing.title}</h1>
        </div>
        <LanguageSelector />
      </header>
      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        {credits === null ? (
          <p className="text-sm text-muted-foreground">{billing.external}</p>
        ) : (
          <>
            <section>
              <p className="text-sm text-muted-foreground">{billing.available}</p>
              <p className="mt-1 font-heading text-4xl font-semibold tracking-tight tabular-nums">
                {formatCredits(credits, locale)}
              </p>
              <p className="mt-3 max-w-xl text-sm text-balance text-muted-foreground">{billing.creditDetails}</p>
            </section>
            <section className="mt-10">
              <h2 className="font-heading text-2xl font-semibold tracking-tight">{billing.plan}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{billing.planDetails}</p>
              <div className="mt-6">
                <PricingTable for="organization" />
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
