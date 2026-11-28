import type { LanguageModelUsage } from "ai";
import { z } from "zod";

import { DOLLAR } from "@/libs/billing/format";

const dollarsPerMillion = z.string().regex(/^\d+(?:\.\d{1,9})?$/);
const ratesSchema = z.object({
  input: dollarsPerMillion,
  output: dollarsPerMillion,
});

function perMillionTokens(dollars: string): bigint {
  const [whole, fraction = ""] = dollars.split(".");
  return BigInt(whole) * DOLLAR + BigInt(fraction.padEnd(9, "0"));
}

export function getModelRates() {
  const input = process.env.MODEL_INPUT_USD_PER_MILLION?.trim();
  const output = process.env.MODEL_OUTPUT_USD_PER_MILLION?.trim();

  if (!input && !output) {
    return undefined;
  }

  const parsed = ratesSchema.safeParse({ input, output });
  if (!parsed.success) {
    throw new Error("Set both MODEL_INPUT_USD_PER_MILLION and MODEL_OUTPUT_USD_PER_MILLION to non-negative USD rates.");
  }

  const rates = {
    input: perMillionTokens(parsed.data.input),
    output: perMillionTokens(parsed.data.output),
  };
  return rates.input > 0n || rates.output > 0n ? rates : undefined;
}

function costOf(tokens: number | undefined, rate: bigint): bigint {
  if (!tokens || tokens < 0) {
    return 0n;
  }

  return (BigInt(tokens) * rate) / 10n ** 6n;
}

export function priceStep(usage: LanguageModelUsage, rates: NonNullable<ReturnType<typeof getModelRates>>): bigint {
  return costOf(usage.inputTokens, rates.input) + costOf(usage.outputTokens, rates.output);
}
