import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  buildEcfXml,
  computeTotals,
  normalizeXsd,
  parseEcf,
  parseInvoice,
  sampleInvoice31,
  sampleInvoice32,
  sampleMeta,
  signEcf,
  validateEcf,
  validateEcfBatch,
  type DocType,
  type Invoice,
} from "../src";
import { XSD_DIR, invoiceArb, metaArb, runs, testCert, xsds } from "./helpers";

const signed = (inv: Invoice, meta = sampleMeta(inv.docType)) => signEcf(buildEcfXml(inv, meta), testCert());

describe("official XSD handling", () => {
  it("the stored e-CF 31 XSD still has the leading-space defect (we must never silently edit it)", () => {
    const raw = readFileSync(resolve(XSD_DIR, "e-CF 31 v.1.0.xsd"), "utf8");
    expect(raw).toContain('name=" IndicadorServicioTodoIncluidoType"');
    expect(normalizeXsd(raw)).toContain('name="IndicadorServicioTodoIncluidoType"');
    expect(normalizeXsd(raw)).not.toContain('name=" ');
  });

  it("without the load-time fix the e-CF 31 schema does not compile", async () => {
    const raw = readFileSync(resolve(XSD_DIR, "e-CF 31 v.1.0.xsd"), "utf8");
    const r = await validateEcf(signed(sampleInvoice31), 31, { 31: raw, 32: xsds[32] }).catch((e: Error) => ({ valid: false, errors: [String(e)] }));
    // normalizeXsd runs inside validateEcf, so it compiles; prove the raw text is what breaks libxml2:
    expect(r.valid).toBe(true);
    const { validateXML } = await import("xmllint-wasm");
    const res = await validateXML({ xml: [{ fileName: "a.xml", contents: signed(sampleInvoice31) }], schema: [{ fileName: "raw.xsd", contents: raw.replace(/^\uFEFF/, "") }] }).catch((e: Error) => e);
    expect(String(res)).toMatch(/IndicadorServicioTodoIncluidoType|failed to compile/);
  });

  it("the signed samples validate (types 31 and 32)", async () => {
    expect(await validateEcf(signed(sampleInvoice31), 31, xsds)).toEqual({ valid: true, errors: [] });
    expect(await validateEcf(signed(sampleInvoice32), 32, xsds)).toEqual({ valid: true, errors: [] });
  });

  it("an UNSIGNED document fails: the schema requires the signature slot after FechaHoraFirma", async () => {
    const r = await validateEcf(buildEcfXml(sampleInvoice31, sampleMeta(31)), 31, xsds);
    expect(r.valid).toBe(false);
    expect(r.errors.join(" ")).toMatch(/Missing child element/i);
  });

  it("failure case: a wrong element value is reported by the schema", async () => {
    const bad = signed(sampleInvoice31).replace("<TipoPago>1</TipoPago>", "<TipoPago>9</TipoPago>");
    const r = await validateEcf(bad, 31, xsds);
    expect(r.valid).toBe(false);
    expect(r.errors.join(" ")).toMatch(/TipoPago/);
  });

  it("failure case: elements out of XSD order are rejected", async () => {
    const x = signed(sampleInvoice31);
    const swapped = x.replace(/(<TipoIngresos>01<\/TipoIngresos>)(<TipoPago>1<\/TipoPago>)/, "$2$1");
    expect(swapped).not.toBe(x);
    expect((await validateEcf(swapped, 31, xsds)).valid).toBe(false);
  });

  it("type 32 must not carry FechaVencimientoSecuencia, type 31 must", async () => {
    const x32 = signed(sampleInvoice32);
    expect(x32).not.toContain("FechaVencimientoSecuencia");
    const injected = x32.replace("<TipoIngresos>", "<FechaVencimientoSecuencia>31-12-2026</FechaVencimientoSecuencia><TipoIngresos>");
    expect((await validateEcf(injected, 32, xsds)).valid).toBe(false);
    const x31 = signed(sampleInvoice31).replace(/<FechaVencimientoSecuencia>[^<]*<\/FechaVencimientoSecuencia>/, "");
    expect((await validateEcf(x31, 31, xsds)).valid).toBe(false);
    expect(() => buildEcfXml(sampleInvoice31, { ...sampleMeta(31), fechaVencimientoSecuencia: undefined })).toThrow(/vencimiento/);
    expect(() => buildEcfXml(sampleInvoice32, { ...sampleMeta(32), fechaVencimientoSecuencia: "2026-12-31" })).toThrow(/no lleva/);
  });

  it("type 32 with no buyer emits an empty <Comprador/> and still validates", async () => {
    const x = signed(sampleInvoice32);
    expect(x).toContain("<Comprador/>");
    expect((await validateEcf(x, 32, xsds)).valid).toBe(true);
  });

  it("the document is namespace-free and has no attributes on ECF", () => {
    const x = signed(sampleInvoice31);
    expect(x).toMatch(/<ECF>/);
    expect(x).not.toMatch(/<ECF[ >][^>]*xmlns/);
  });

  it("hostile text is escaped, not interpreted", async () => {
    const inv = parseInvoice({
      ...sampleInvoice31,
      lines: [{ name: 'Cable <script>alert("x")</script> & "co" ]]> \u0000 \u0007', quantity: "1", unitPrice: "10", rate: "ITBIS18", kind: "BIEN" }],
    });
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;
    const x = signed(inv.value);
    expect(x).not.toContain("<script>");
    expect(x).toContain("&lt;script&gt;");
    expect((await validateEcf(x, 31, xsds)).valid).toBe(true);
    expect(parseEcf(x).invoice.lines[0]!.name).toBe(inv.value.lines[0]!.name);
  });
});

// ---------------------------------------------------------------------------
// Invariant 2: every generated e-CF validates against the official XSD after signing.
// Batched: 100 runs x 10 documents = 1000 documents per type, one libxml2 run per batch.
// ---------------------------------------------------------------------------

describe("PROPERTY 2: every generated e-CF validates against the official XSD after signing", () => {
  for (const docType of [31, 32] as DocType[]) {
    it(`type ${docType}: 1000 generated, signed documents are XSD-valid`, async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(invoiceArb(docType).chain((inv) => metaArb(docType).map((meta) => ({ inv, meta }))), { minLength: 10, maxLength: 10 }),
          async (cases) => {
            const docs = cases.map(({ inv, meta }) => signEcf(buildEcfXml(inv, meta), testCert()));
            const results = await validateEcfBatch(docs, docType, xsds);
            const firstBad = results.findIndex((r) => !r.valid);
            if (firstBad >= 0) throw new Error(`doc ${firstBad} invalid: ${results[firstBad]!.errors.slice(0, 3).join(" | ")}\n${docs[firstBad]!.slice(0, 600)}`);
          },
        ),
        { numRuns: Math.ceil(runs(1000) / 10) }, // 10 documents per run
      );
    });
  }
});

// ---------------------------------------------------------------------------
// Invariant 5: parse(serialize(invoice)) is identical.
// ---------------------------------------------------------------------------

describe("PROPERTY 5: parse(serialize(invoice)) is identical", () => {
  it("XML round trip: invoice and meta come back unchanged", () => {
    fc.assert(
      fc.property(invoiceArb().chain((inv) => metaArb(inv.docType).map((meta) => ({ inv, meta }))), ({ inv, meta }) => {
        const unsigned = parseEcf(buildEcfXml(inv, meta));
        expect(unsigned.invoice).toEqual(inv);
        expect(unsigned.meta).toEqual(meta);
        expect(unsigned.hasSignature).toBe(false);
        const withSig = parseEcf(signEcf(buildEcfXml(inv, meta), testCert()));
        expect(withSig.invoice).toEqual(inv);
        expect(withSig.hasSignature).toBe(true);
      }),
      { numRuns: runs(500) },
    );
  });

  it("JSON round trip: canonical invoices are stable under stringify/parse and under re-canonicalization", () => {
    fc.assert(
      fc.property(invoiceArb(), (inv) => {
        const again = parseInvoice(JSON.parse(JSON.stringify(inv)));
        expect(again.ok).toBe(true);
        if (again.ok) expect(again.value).toEqual(inv);
        const twice = parseInvoice(inv);
        expect(twice.ok && JSON.stringify(twice.value)).toBe(JSON.stringify(inv));
      }),
      { numRuns: runs(1000) },
    );
  });
});

// ---------------------------------------------------------------------------
// The generators must actually cover what the spec asks for. This guards against a property test
// that passes only because the generator is narrow.
// ---------------------------------------------------------------------------

describe("generator coverage", () => {
  it("covers every rate, both types, all payments, many lines, large amounts and the RD$250,000 boundary", () => {
    const sample = fc.sample(invoiceArb(), { numRuns: 3000, seed: 42 });
    const rates = new Set(sample.flatMap((i) => i.lines.map((l) => l.rate)));
    expect([...rates].sort()).toEqual(["EXENTO", "ITBIS0", "ITBIS16", "ITBIS18"]);
    expect(new Set(sample.map((i) => i.docType))).toEqual(new Set([31, 32]));
    expect(new Set(sample.map((i) => i.payment)).size).toBe(4);
    expect(sample.some((i) => i.lines.length >= 100)).toBe(true);
    expect(sample.some((i) => i.pricesIncludeItbis) && sample.some((i) => !i.pricesIncludeItbis)).toBe(true);
    const totals = sample.map((i) => computeTotals(i).montoTotal);
    expect(totals.some((t) => t >= 10n ** 12n)).toBe(true); // 10^10 pesos and up
    const near = sample.filter((i) => i.docType === 32).map((i) => computeTotals(i).montoTotal);
    expect(near.some((t) => t >= 24_999_990n && t < 25_000_000n)).toBe(true);
    expect(near.some((t) => t >= 25_000_000n && t <= 25_000_010n)).toBe(true);
    expect(sample.some((i) => i.buyer === undefined)).toBe(true);
    expect(sample.some((i) => /[&<>"']/.test(i.lines[0]!.name))).toBe(true);
    expect(sample.some((i) => /[áéíóúñ]/.test(i.lines[0]!.name))).toBe(true);
  });
});
