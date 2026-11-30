import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";

import { getCreditBalance } from "@/libs/billing/ledger";
import { getModelRates } from "@/libs/billing/pricing";
import { reconcileCredits } from "@/libs/billing/reconcile";

import { BillingBalance, BillingView } from "./billing-view";

export default async function BillingPage() {
  const { orgId } = await auth.protect({ unauthenticatedUrl: "/sign-in" });
  const metered = Boolean(getModelRates());
  return (
    <BillingView metered={metered}>
      {metered && (
        <Suspense fallback={<BillingBalance />}>
          <ReconciledBalance orgId={orgId} />
        </Suspense>
      )}
    </BillingView>
  );
}

async function ReconciledBalance({ orgId }: { orgId: string | null | undefined }) {
  // This is where someone lands after checkout, so it is where the months an
  // organization has paid for are turned into ledger rows. Reconciling costs a
  // read of the subscription and, all but the first time each month, an insert
  // that conflicts and does nothing.
  if (orgId) await reconcileCredits(orgId);
  return <BillingBalance credits={await getCreditBalance(orgId)} />;
}
