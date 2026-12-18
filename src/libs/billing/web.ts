import "server-only";

import { cache } from "react";

import { getModelRates } from "@/libs/billing/pricing";
import { ensureGoResponse, goWeb } from "@/libs/go-web";

async function credits(reconcile: boolean) {
  const response = await goWeb("/api/credits", reconcile ? { method: "POST", body: {} } : undefined);
  await ensureGoResponse(response);
  const data = (await response.json()) as { credits: string | null };
  return data.credits === null ? null : BigInt(data.credits);
}

export const getMeteredCreditBalance = cache(() => (getModelRates() ? credits(false) : Promise.resolve(null)));

export async function getReconciledCreditBalance() {
  return credits(true);
}
