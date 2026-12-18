"use client";

import { PricingTable } from "@clerk/nextjs";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { MobileSidebarTrigger } from "@/components/workspace/app-sidebar";
import { useI18n } from "@/i18n/context";
import { formatCredits } from "@/libs/billing/format";

export function BillingBalance({ credits }: { credits?: bigint }) {
  const { locale, messages } = useI18n();
  const { billing } = messages;
  return (
    <section aria-busy={credits === undefined}>
      <p className="text-sm text-muted-foreground">{billing.available}</p>
      {credits === undefined ? (
        <Skeleton className="mt-1 h-10 w-28 motion-reduce:animate-none" />
      ) : (
        <p className="mt-1 font-heading text-4xl font-semibold tracking-tight tabular-nums">
          {formatCredits(credits, locale)}
        </p>
      )}
      <p className="mt-3 max-w-xl text-sm text-balance text-muted-foreground">{billing.creditDetails}</p>
    </section>
  );
}

export function BillingView({ children, metered }: { children: ReactNode; metered: boolean }) {
  const { messages } = useI18n();
  const { billing } = messages;

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4">
        <MobileSidebarTrigger />
        <h1 className="font-heading text-sm font-medium">{billing.title}</h1>
      </header>
      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        {metered ? (
          <>
            {children}
            <section className="mt-10">
              <h2 className="font-heading text-2xl font-semibold tracking-tight">{billing.plan}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{billing.planDetails}</p>
              <div className="mt-6">
                <PricingTable for="organization" />
              </div>
            </section>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{billing.external}</p>
        )}
      </div>
    </div>
  );
}
