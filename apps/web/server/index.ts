// Starts the Facturastein web server: the API plus the built SPA (apps/web/dist). One Node process.
//   PORT=4091 RNC_SOURCE=fixture|dgii ANTHROPIC_API_KEY=... OPENAI_API_KEY=... npx tsx apps/web/server/index.ts
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { loadOfficialXsds } from "@facturastein/core/node/xsd-files";
import { extractorFromEnv, transcriberFromEnv } from "@facturastein/ai";
import { loadDefaultRegistry } from "@facturastein/mcp-rnc";
import { createApp, loadOrCreateSigning } from "./app";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const dist = resolve(here, "../dist");

const app = createApp({
  extractor: extractorFromEnv(),
  transcriber: transcriberFromEnv(),
  // Demos use the synthetic fixture (privacy); RNC_SOURCE=dgii loads DGII's public file if it was fetched.
  registry: loadDefaultRegistry({ preferFixture: process.env.RNC_SOURCE !== "dgii" }),
  xsd: loadOfficialXsds(resolve(repo, "data/dgii/xsd")),
  signing: loadOrCreateSigning(resolve(repo, ".secrets")),
  proxySecret: process.env.PROXY_SECRET || undefined,
});
app.use("/*", serveStatic({ root: dist.replace(/\\/g, "/"), rewriteRequestPath: (p) => p }));
app.get("*", serveStatic({ path: resolve(dist, "index.html").replace(/\\/g, "/") }));

const port = Number(process.env.PORT ?? 4091);
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (info) => {
  console.log(`[facturastein] http://${info.address}:${info.port}  extractor=${extractorFromEnv().name}  transcriber=${transcriberFromEnv()?.name ?? "none"}`);
});
