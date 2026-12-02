#!/usr/bin/env node
// stdio entry point for facturastein-rnc. Run from the repo root: node --import tsx packages/mcp-rnc/src/main.ts
// Logs go to stderr only (stdout is the MCP channel).
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, loadDefaultRegistry } from "./server";

const registry = loadDefaultRegistry({ preferFixture: process.env.RNC_FIXTURE === "1" });
console.error(`[facturastein-rnc] ${registry.source}: ${JSON.stringify(registry.stats)}`);
await createServer(registry).connect(new StdioServerTransport());
