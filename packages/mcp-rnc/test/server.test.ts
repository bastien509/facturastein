// MCP-1..9: a real MCP client talks to the server over the SDK's in-memory transport (no child process).
// Runs on the synthetic fixture only; the real DGII file is checked separately (skipped when absent).
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { makeCedula, makeRnc } from "@facturastein/core";
import { RncRegistry } from "../src/registry";
import { FIXTURE_FILE, REAL_FILE, createServer } from "../src/server";

let client: Client;
const registry = RncRegistry.fromFile(FIXTURE_FILE, "fixture");

beforeAll(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(registry).connect(b);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(a);
});

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args });
  return { isError: r.isError === true, data: JSON.parse((r.content as Array<{ text: string }>)[0]!.text) };
}

describe("facturastein-rnc MCP server (fixture)", () => {
  it("lists exactly the three read-only tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["rnc_lookup", "search_by_name", "validate_id"]);
  });

  it("loads the DGII format: latin-1 names, joins the broken record, keeps cédulas apart", () => {
    expect(registry.stats).toMatchObject({ records: 8, rncRecords: 7, cedulas: 1, joinedBrokenRecords: 1, skippedMalformed: 0 });
  });

  it("validate_id: RNC and cédula, with and without dashes; a typo is caught", async () => {
    const rnc = makeRnc("99900002");
    expect((await call("validate_id", { id: rnc })).data).toMatchObject({ kind: "rnc", checkDigitValid: true });
    expect((await call("validate_id", { id: `${rnc.slice(0, 1)}-${rnc.slice(1, 3)}-${rnc.slice(3, 8)}-${rnc.slice(8)}` })).data).toMatchObject({ kind: "rnc", checkDigitValid: true });
    const typo = rnc.slice(0, 8) + String((Number(rnc[8]) + 1) % 10);
    expect((await call("validate_id", { id: typo })).data.checkDigitValid).toBe(false);
    expect((await call("validate_id", { id: makeCedula("9990000003") })).data).toMatchObject({ kind: "cedula", checkDigitValid: true });
  });

  it("rnc_lookup: returns razón social with ñ decoded from latin-1, estado and régimen", async () => {
    const { data } = await call("rnc_lookup", { id: makeRnc("99900001") });
    expect(data).toMatchObject({ found: true, kind: "rnc", checkDigitValid: true, razonSocial: "COLMADO DOÑA CARMEN SRL", estado: "ACTIVO", regimen: "NORMAL", source: "fixture" });
  });

  it("rnc_lookup: the record broken by a line break comes back whole", async () => {
    const { data } = await call("rnc_lookup", { id: makeRnc("99900006") });
    expect(data).toMatchObject({ found: true, razonSocial: "COMERCIAL LOS REYES SRL", estado: "ACTIVO" });
  });

  it("rnc_lookup: honest about an ID in the registry whose check digit fails", async () => {
    const bad = `99900007${(Number(makeRnc("99900007").slice(-1)) + 1) % 10}`;
    const { data } = await call("rnc_lookup", { id: bad });
    expect(data).toMatchObject({ found: true, checkDigitValid: false });
    expect(data.note).toMatch(/dígito verificador/);
  });

  it("rnc_lookup: never returns the name of a natural person (cédula)", async () => {
    const { data } = await call("rnc_lookup", { id: makeCedula("9990000003") });
    expect(data).toMatchObject({ found: true, kind: "cedula" });
    expect(JSON.stringify(data)).not.toMatch(/PERSONA FICTICIA/);
  });

  it("rnc_lookup: unknown valid RNC is reported as not found", async () => {
    expect((await call("rnc_lookup", { id: makeRnc("99900099") })).data).toMatchObject({ found: false, checkDigitValid: true });
  });

  it("search_by_name: accent-insensitive, legal entities only, cédula names never listed", async () => {
    expect((await call("search_by_name", { query: "dona carmen" })).data.results).toEqual([{ id: makeRnc("99900001"), razonSocial: "COLMADO DOÑA CARMEN SRL", estado: "ACTIVO" }]);
    expect((await call("search_by_name", { query: "persona ficticia" })).data.results).toEqual([]);
  });

  it("search_by_name: rejects queries shorter than 3 characters (schema)", async () => {
    const r = await client.callTool({ name: "search_by_name", arguments: { query: "ab" } });
    expect(r.isError).toBe(true);
  });
});

// Real DGII file (not committed; fetched with scripts/fetch-rnc.mjs). Measures load time and memory (T3.2).
describe.skipIf(!existsSync(REAL_FILE))("real DGII registry (local only)", () => {
  // 16 records are split by line breaks, some over THREE physical lines (pipe counts 1+1+8), 43 lines in all.
  // research.md first estimated 22 records assuming two lines each; corrected 2026-12-01 (journal).
  it("loads about 800k records, joins the 16 broken ones, keeps cédulas nameless", () => {
    const before = process.memoryUsage().heapUsed;
    const real = RncRegistry.fromFile(REAL_FILE, "dgii-2026-11-21");
    const heapMb = Math.round((process.memoryUsage().heapUsed - before) / 1e6);
    console.log(`[real RNC] ${JSON.stringify(real.stats)} heap +${heapMb} MB`);
    expect(real.stats.records).toBeGreaterThan(799_000);
    expect(real.stats.joinedBrokenRecords).toBe(16);
    expect(real.stats.records + real.stats.skippedMalformed).toBe(799_842 + 16);
    expect(real.stats.rncRecords).toBeGreaterThan(506_000);
  });
});
