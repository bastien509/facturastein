// T4.2: the web API end to end, in process (no network, mock extractor, synthetic RNC fixture).
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateTestCertificate } from "@facturastein/core";
import { loadOfficialXsds } from "@facturastein/core/node/xsd-files";
import { mockExtractor, type Extractor } from "@facturastein/ai";
import { loadDefaultRegistry } from "@facturastein/mcp-rnc";
import { createApp } from "../server/app";
import { DEMO_MESSAGES } from "../src/demos";
import { money, summarize, toCsv } from "../src/ledger";

const repo = resolve(__dirname, "../../..");
const xsd = loadOfficialXsds(resolve(repo, "data/dgii/xsd"));
const signing = generateTestCertificate(new Date());
const registry = loadDefaultRegistry({ preferFixture: true });
const make = (extractor: Extractor = mockExtractor, rateLimit?: { max: number; windowMs: number }) =>
  createApp({ extractor, registry, xsd, signing, rateLimit, now: () => new Date("2026-12-01T15:00:00Z") });
const post = (app: ReturnType<typeof make>, path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("web API", () => {
  it("health reports the extractor and the honesty marker, with strict headers", async () => {
    const res = await make().request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, extractor: "mock", transcriber: null, honesty: "PRUEBA - NO ENVIADO A DGII" });
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });

  it("issues the type 31 demo with a verified signature and the four crew roles ok", async () => {
    const res = await post(make(), "/api/issue", { message: DEMO_MESSAGES[0].text.es });
    const r = await res.json();
    expect(r.status).toBe("issued");
    expect(r.invoice.docType).toBe(31);
    expect(r.invoice.totals.totalDisplay).toBe("RD$4,682.50");
    expect(r.invoice.issueDate).toBe("2026-12-01");
    expect(r.crew.map((c: { status: string }) => c.status)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(r.invoice.ticketHtml).toContain('class="ticket"');
    expect(r.reply).not.toMatch(/aprobad/i);
    const v = await (await post(make(), "/api/verify", { xml: r.invoice.xml })).json();
    expect(v.status).toBe("valid");
  });

  it("'Alterar un byte' breaks the signature and the Contador blocks it", async () => {
    const r = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[1].text.es })).json();
    expect(r.invoice.docType).toBe(32);
    const v = await (await post(make(), "/api/verify", { xml: r.invoice.xml, tamper: true })).json();
    expect(v.status).not.toBe("valid");
    expect(v.contador.status).toBe("block");
    expect(v.changed.from).not.toBe(v.changed.to);
  });

  it("asks a question instead of inventing a missing price", async () => {
    const r = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[2].text.es })).json();
    expect(r.status).toBe("needs_info");
    expect(r.invoice).toBeUndefined();
  });

  it("WEB-12: AI down -> canned demos fall back to the labelled mock; other text does not", async () => {
    const down: Extractor = { name: "claude-opus-5-5", extract: async () => ({ error: "unreachable" }) };
    const ok = await (await post(make(down), "/api/issue", { message: DEMO_MESSAGES[0].text.es })).json();
    expect(ok.status).toBe("issued");
    expect(ok.extractor).toMatch(/offline/);
    const other = await (await post(make(down), "/api/issue", { message: "Vendí una cosa rara a 50" })).json();
    expect(other.status).not.toBe("issued");
  });

  it("rejects empty and oversize input, and rate-limits per IP", async () => {
    expect((await post(make(), "/api/issue", { message: "  " })).status).toBe(400);
    expect((await post(make(), "/api/issue", { message: "x".repeat(4001) })).status).toBe(413);
    const app = make(mockExtractor, { max: 2, windowMs: 60_000 });
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await post(app, "/api/issue", { message: DEMO_MESSAGES[1].text.es })).status);
    expect(codes).toEqual([200, 200, 429]);
  });

  it("transcribe answers 503 in Spanish when no key is configured", async () => {
    const res = await make().request("/api/transcribe", { method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array(10) });
    expect(res.status).toBe(503);
  });
});

describe("browser ledger math", () => {
  const row = (docType: 31 | 32, total: string, itbis: string) => ({
    encf: `E${docType}${total}`, docType, issueDate: "2026-12-01", buyer: "=HYPERLINK(\"x\")", totalCents: total, itbisCents: itbis,
    itbis18Cents: itbis, itbis16Cents: "0", exentoCents: "0", gravadoCents: (BigInt(total) - BigInt(itbis)).toString(), savedAt: 1,
  });
  it("sums cents with BigInt and formats RD$", () => {
    const s = summarize([row(31, "468250", "43200"), row(32, "57696", "7596")]);
    expect(money(s.total)).toBe("RD$5,259.46");
    expect(s.count31).toBe(1);
    expect(money(0n)).toBe("RD$0.00");
  });
  it("CSV neutralizes spreadsheet formulas", () => {
    const csv = toCsv([row(31, "468250", "43200")]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain("4682.50");
  });
});

describe("proxy secret", () => {
  it("rejects API calls without the proxy header when a secret is set", async () => {
    const app = createApp({ extractor: mockExtractor, registry, xsd, signing, proxySecret: "s3cret-value" });
    expect((await app.request("/api/health")).status).toBe(403);
    expect((await app.request("/api/health", { headers: { "x-facturastein-proxy": "wrong-value!" } })).status).toBe(403);
    expect((await app.request("/api/health", { headers: { "x-facturastein-proxy": "s3cret-value" } })).status).toBe(200);
  });
});

describe("English (web demo default language)", () => {
  it("issues the English type 31 demo with English reply and crew findings; the receipt stays Spanish", async () => {
    const r = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[0].text.en })).json();
    expect(r.status).toBe("issued");
    expect(r.invoice.totals.totalDisplay).toBe("RD$4,682.50");
    expect(r.replyEn).toMatch(/^Done, Doña Carmen/);
    expect(r.replyEn).toMatch(/TEST document: nothing was sent to DGII/);
    expect(r.replyEn).not.toMatch(/approved/i);
    expect(r.crew.every((c: { findings: { messageEn?: string }[] }) => c.findings.every((f) => typeof f.messageEn === "string"))).toBe(true);
    expect(r.invoice.ticketText).toMatch(/FACTURA DE CR[ÉE]DITO FISCAL/);
  });
  it("English consumer demo matches the Spanish one to the cent", async () => {
    const en = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[1].text.en })).json();
    const es = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[1].text.es })).json();
    expect(en.invoice.totals.totalCents).toBe(es.invoice.totals.totalCents);
    expect(en.invoice.totals.totalDisplay).toBe("RD$656.96");
  });
  it("asks for the missing price in English, never invents it", async () => {
    const r = await (await post(make(), "/api/issue", { message: DEMO_MESSAGES[2].text.en })).json();
    expect(r.status).toBe("needs_info");
    expect(r.questionsEn[0]).toMatch(/What price did you sell/);
  });
  it("errors carry both languages", async () => {
    const r = await (await post(make(), "/api/issue", { message: "" })).json();
    expect(r).toMatchObject({ error: expect.any(String), errorEn: "Type or record the sale first." });
  });
});
