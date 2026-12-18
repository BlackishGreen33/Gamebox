import "server-only";

import { auth } from "@clerk/nextjs/server";

function webOrigin() {
  if (process.env.VERCEL_ENV === "production") {
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (!host) throw new Error("Missing Vercel production hostname");
    return `https://${host}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? "3000"}`;
}

export async function goWeb(
  path: `/api/${string}`,
  request?: { method: "PATCH" | "POST" | "DELETE"; body: unknown },
  access: "session" | "public" = "session",
) {
  const user = access === "session" ? await auth() : null;
  const jwt = user?.userId ? await user.getToken() : null;
  const origin = webOrigin();
  const destination = new URL(path, origin);
  if (destination.origin !== origin) throw new Error("Invalid Go route");
  const multipart = request?.body instanceof FormData ? request.body : undefined;
  return fetch(destination, {
    cache: "no-store",
    redirect: "error",
    headers: {
      ...(jwt && { authorization: `Bearer ${jwt}` }),
      ...(request && !multipart && { "content-type": "application/json" }),
    },
    method: request?.method ?? "GET",
    body: multipart ?? (request ? JSON.stringify(request.body) : undefined),
  });
}

export async function ensureGoResponse(response: Response) {
  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(result?.error ?? `Go request failed (${response.status})`);
  }
}
