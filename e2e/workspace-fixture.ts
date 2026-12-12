import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import type { Page, Route } from "@playwright/test";

import type { FixtureOptions } from "./fixtures/data";

const require = createRequire(import.meta.url);
export const workspaceOrigin = "https://workspace.gamebox.test";
export const sandboxOrigin = "https://sandbox.gamebox.test";
const bundles = new Map<string, ReturnType<typeof buildWorkspace>>();

async function buildWorkspace(root: string): Promise<{ script: string; css: string }> {
  const fixtureRoot = resolve(root, "e2e/fixtures");
  const tailwind = require("@tailwindcss/postcss");
  const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
  const esbuild = createRequire(require.resolve("vitest"))("esbuild");
  const file = resolve(root, "src/app/globals.css");
  const [{ outputFiles }, { css }] = await Promise.all([
    esbuild.build({
      entryPoints: [resolve(fixtureRoot, "workspace.tsx")],
      bundle: true,
      define: { "process.env.NODE_ENV": '"production"' },
      jsx: "automatic",
      write: false,
      plugins: [
        {
          name: "workspace-test-services",
          setup(build: {
            onResolve: (
              options: { filter: RegExp },
              callback: (args: { path: string; resolveDir: string }) => object,
            ) => void;
          }) {
            build.onResolve(
              {
                filter:
                  /^(?:next\/(?:link|navigation|dynamic)|@clerk\/nextjs|@sentry\/nextjs|@trigger\.dev\/sdk\/chat|@\/libs\/games\/(?:actions|chat-actions|conversation-actions|organization-actions))$/,
              },
              ({ path }) =>
                path === "next/link" || path === "next/dynamic"
                  ? { path, namespace: "next-fixture" }
                  : { path: resolve(fixtureRoot, "browser-services.tsx") },
            );
          },
        },
        {
          name: "workspace-test-default-exports",
          setup(build: {
            onLoad: (
              options: { filter: RegExp; namespace: string },
              callback: (args: { path: string }) => object,
            ) => void;
          }) {
            build.onLoad({ filter: /.*/, namespace: "next-fixture" }, ({ path }) => ({
              contents: `export { ${path === "next/link" ? "Link" : "dynamic"} as default } from "./browser-services";`,
              resolveDir: fixtureRoot,
              loader: "js",
            }));
          },
        },
      ],
    }),
    readFile(file, "utf8").then((source) => postcss([tailwind({ base: root })]).process(source, { from: file })),
  ]);
  return { script: outputFiles[0].text, css };
}

/** Every browser request is served in-memory. The production app has no fixture route. */
export async function mountWorkspace(
  page: Page,
  options: FixtureOptions = {},
  serve?: (route: Route, url: URL) => Promise<void> | undefined,
  root = process.cwd(),
) {
  const bundle = bundles.get(root) ?? buildWorkspace(root);
  bundles.set(root, bundle);
  const assets = await bundle;
  const requests: { path: string; method: string; body: string | null }[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === workspaceOrigin && request.isNavigationRequest()) {
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>',
      });
    }
    if (url.origin === workspaceOrigin && url.pathname === "/fixture.js") {
      return route.fulfill({ contentType: "text/javascript", body: assets.script });
    }
    if (url.origin === workspaceOrigin && url.pathname === "/fixture.css") {
      return route.fulfill({ contentType: "text/css", body: assets.css });
    }
    if (url.origin === workspaceOrigin && url.pathname === "/logo.svg") {
      return route.fulfill({ contentType: "image/svg+xml", path: resolve("public/logo.svg") });
    }
    requests.push({ path: url.pathname, method: request.method(), body: request.postData() });
    if (serve) {
      const result = serve(route, url);
      if (result) return result;
    }
    if (url.origin === workspaceOrigin && url.pathname.endsWith("/chat")) {
      return route.fulfill({
        json: {
          messages: options.messages ?? [],
          phase: "idle",
          received: false,
          hasPreview: Boolean(options.hasPreview),
        },
      });
    }
    return route.abort();
  });
  await page.addInitScript({ content: `window.gameboxFixture = ${JSON.stringify(options)};` });
  return requests;
}
