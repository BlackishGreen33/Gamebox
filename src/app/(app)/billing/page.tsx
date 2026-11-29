import { auth } from "@clerk/nextjs/server";

import { getCreditBalance } from "@/libs/billing/ledger";
import { getModelRates } from "@/libs/billing/pricing";
import { reconcileCredits } from "@/libs/billing/reconcile";

import { BillingView } from "./billing-view";

export default async function BillingPage() {
  await auth.protect({ unauthenticatedUrl: "/sign-in" });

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

  return <BillingView credits={credits} />;
}
