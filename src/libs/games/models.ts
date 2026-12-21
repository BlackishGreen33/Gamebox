import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";

const modelEnv = z.object({
  OPENAI_BASE_URL: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^https?$/ }))
    .transform((value) => new URL(value))
    .refine((url) => !url.username && !url.password && !url.search && !url.hash)
    .transform((url) => url.href.replace(/\/+$/, ""))
    .refine((baseURL) => !baseURL.endsWith("/chat/completions")),
  OPENAI_API_KEY: z.string().trim().min(1),
  OPENAI_MODEL: z.string().trim().min(1),
});

export function getGameModelId() {
  return process.env.OPENAI_MODEL?.trim() || undefined;
}

// Resolve on demand. This module is shared by Next.js and the Trigger.dev worker.
export function getGameModel({
  includeUsage = false,
  buildGame = false,
}: { includeUsage?: boolean; buildGame?: boolean } = {}) {
  const parsed = modelEnv.safeParse(process.env);

  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error("Set valid model environment variables: " + fields + ".");
  }

  const { OPENAI_BASE_URL, OPENAI_API_KEY, OPENAI_MODEL } = parsed.data;
  const lowerBuildReasoning =
    buildGame && OPENAI_MODEL === "deepseek-flash" && new URL(OPENAI_BASE_URL).origin === "https://api.deepseek.com";
  return createOpenAICompatible({
    name: "openai-compatible",
    baseURL: OPENAI_BASE_URL,
    apiKey: OPENAI_API_KEY,
    includeUsage,
    transformRequestBody: lowerBuildReasoning ? (body) => ({ ...body, reasoning_effort: "low" }) : undefined,
  }).chatModel(OPENAI_MODEL);
}
