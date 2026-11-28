import type { LanguageModelUsage } from "ai";
import { afterEach, expect, it, vi } from "vitest";

import { getModelRates, priceStep } from "@/libs/billing/pricing";

afterEach(() => vi.unstubAllEnvs());

it("charges the configured rates for all reported input and output tokens", () => {
  vi.stubEnv("MODEL_INPUT_USD_PER_MILLION", "0.25");
  vi.stubEnv("MODEL_OUTPUT_USD_PER_MILLION", "1.5");

  const rates = getModelRates();
  if (!rates) throw new Error("Expected model billing to be enabled");

  const usage: LanguageModelUsage = {
    inputTokens: 175,
    inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 50, cacheWriteTokens: 25 },
    outputTokens: 20,
    outputTokenDetails: { textTokens: 20, reasoningTokens: undefined },
    totalTokens: 195,
  };
  expect(priceStep(usage, rates)).toBe(73_750n);
});

it("leaves model billing disabled when no prices are configured", () => {
  vi.stubEnv("MODEL_INPUT_USD_PER_MILLION", "");
  vi.stubEnv("MODEL_OUTPUT_USD_PER_MILLION", undefined);
  expect(getModelRates()).toBeUndefined();
});

it("requires both rates when model billing is configured", () => {
  vi.stubEnv("MODEL_INPUT_USD_PER_MILLION", "0.25");
  vi.stubEnv("MODEL_OUTPUT_USD_PER_MILLION", undefined);
  expect(getModelRates).toThrow("Set both MODEL_INPUT_USD_PER_MILLION and MODEL_OUTPUT_USD_PER_MILLION");
});
