import { PricingTable } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { LanguageSelector } from "@/components/language-selector";
import { formatCredits } from "@/libs/billing/format";
import { getCreditBalance } from "@/libs/billing/ledger";
import { getModelRates } from "@/libs/billing/pricing";
import { reconcileCredits } from "@/libs/billing/reconcile";
import { getI18n } from "@/libs/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { messages } = await getI18n();
  return { title: messages.billing.title };
}

export default async function BillingPage() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });

  const { locale, messages } = await getI18n();
  const { billing } = messages;
  const { orgId } = await auth();
  const rates = getModelRates();

  // This is where someone lands after checkout, so it is where the months an
  // organization has paid for are turned into ledger rows. Reconciling costs a
  // read of the subscription and, all but the first time each month, an insert
  // that conflicts and does nothing.
  if (orgId && rates) {
    await reconcileCredits(orgId);
  }

  const credits = rates ? await getCreditBalance(orgId) : null;

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <span className="font-heading text-sm font-medium">{billing.title}</span>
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
