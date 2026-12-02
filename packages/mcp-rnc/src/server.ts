// facturastein-rnc: MCP server (stdio) over DGII's public RNC registry. design.md section 5, MCP-1..9.
// Three read-only tools: validate_id (pure, no dataset), rnc_lookup, search_by_name.
// Data: data/rnc/TMP/DGII_RNC.TXT when present (fetch with scripts/fetch-rnc.mjs), otherwise the synthetic
// fixture data/fixtures/rnc-sample.txt. Never returns names of natural persons (cédulas).
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkId } from "@facturastein/core";
import { RncRegistry } from "./registry";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const REAL_FILE = resolve(repo, "data/rnc/TMP/DGII_RNC.TXT");
export const FIXTURE_FILE = resolve(repo, "data/fixtures/rnc-sample.txt");

/** Loads the real registry if it was fetched, otherwise the synthetic fixture (CI, tests, demos). */
export function loadDefaultRegistry(opts: { preferFixture?: boolean } = {}): RncRegistry {
  if (!opts.preferFixture && existsSync(REAL_FILE)) return RncRegistry.fromFile(REAL_FILE, "dgii-2026-11-21");
  return RncRegistry.fromFile(FIXTURE_FILE, "fixture");
}

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

export function createServer(registry: RncRegistry): McpServer {
  const server = new McpServer({ name: "facturastein-rnc", version: "0.3.0" }, { capabilities: { tools: {} } });

  server.registerTool(
    "validate_id",
    {
      description:
        "Check a Dominican tax ID without any dataset: 9-digit RNC (mod 11 check digit) or 11-digit cédula (Luhn). " +
        "Detects most typing errors (the RNC check cannot catch about 3% of single-digit changes).",
      inputSchema: { id: z.string().min(1).max(40).describe("RNC or cédula, with or without dashes, e.g. 1-01-12345-6") },
    },
    async ({ id }) => json(checkId(id)),
  );

  server.registerTool(
    "rnc_lookup",
    {
      description:
        "Look an RNC or cédula up in DGII's public RNC registry. For 9-digit RNCs returns razón social, estado, régimen " +
        "and actividad. For cédulas returns only whether it is registered (no names: privacy). Also reports IDs that are " +
        "in the registry although their check digit fails.",
      inputSchema: { id: z.string().min(1).max(40).describe("RNC or cédula") },
    },
    async ({ id }) => json(registry.lookup(id)),
  );

  server.registerTool(
    "search_by_name",
    {
      description: "Find legal entities (9-digit RNCs only) by razón social or nombre comercial. Accent-insensitive, 3+ characters, at most 10 results.",
      inputSchema: {
        query: z.string().min(3).max(80).describe("Part of the business name, e.g. 'ferreteria juan'"),
        limit: z.number().int().min(1).max(10).optional(),
      },
    },
    async ({ query, limit }) => json({ source: registry.source, results: registry.searchByName(query, limit ?? 10) }),
  );

  return server;
}
