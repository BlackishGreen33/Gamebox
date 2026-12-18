import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";

import { getModelRates } from "@/libs/billing/pricing";
import { getReconciledCreditBalance } from "@/libs/billing/web";

import { BillingBalance, BillingView } from "./billing-view";

export default async function BillingPage() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });
  const metered = Boolean(getModelRates());
  return (
    <BillingView metered={metered}>
      {metered && (
        <Suspense fallback={<BillingBalance />}>
          <ReconciledBalance />
        </Suspense>
      )}
    </BillingView>
  );
}

async function ReconciledBalance() {
  return <BillingBalance credits={(await getReconciledCreditBalance()) ?? undefined} />;
}
