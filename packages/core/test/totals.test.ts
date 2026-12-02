import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { XMLParser } from "fast-xml-parser";
import {
  buildEcfXml,
  computeTotals,
  formatCents,
  invoiceIssues,
  parseInvoice,
  sampleInvoice31,
  sampleInvoice32,
  sampleMeta,
  type Invoice,
} from "../src";
import { invoiceArb, metaArb, runs } from "./helpers";

const must = (raw: unknown): Invoice => {
  const r = parseInvoice(raw);
  if (!r.ok) throw new Error(r.issues.join("; "));
  return r.value;
};

describe("totals: hand-checked invoices", () => {
  it("sample 31: 2 x 1200 at 18% plus one exempt line of 1850.50", () => {
    const t = computeTotals(sampleInvoice31);
    expect(formatCents(t.lines[0]!.amountCents)).toBe("2400.00");
    expect(formatCents(t.lines[1]!.amountCents)).toBe("1850.50");
    expect(formatCents(t.groups.ITBIS18.baseCents)).toBe("2400.00");
    expect(formatCents(t.groups.ITBIS18.itbisCents)).toBe("432.00");
    expect(formatCents(t.montoExento)).toBe("1850.50");
    expect(formatCents(t.totalItbis)).toBe("432.00");
    expect(formatCents(t.montoTotal)).toBe("4682.50");
  });

  it("sample 32 (prices include ITBIS): 2 x 236 at 18% plus a 0% line of 100", () => {
    const t = computeTotals(sampleInvoice32);
    expect(formatCents(t.groups.ITBIS18.baseCents)).toBe("400.00"); // 472 / 1.18
    expect(formatCents(t.groups.ITBIS18.itbisCents)).toBe("72.00");
    expect(formatCents(t.groups.ITBIS0.baseCents)).toBe("100.00");
    expect(formatCents(t.montoGravadoTotal)).toBe("500.00");
    expect(formatCents(t.montoTotal)).toBe("572.00");
    expect(t.inclusiveDriftCents).toBe(0n);
  });

  it("16% group and rounding on the ITBIS amount", () => {
    const inv = must({
      ...sampleInvoice31,
      lines: [{ name: "Servicio", quantity: "1", unitPrice: "0.25", rate: "ITBIS16", kind: "SERVICIO" }],
    });
    const t = computeTotals(inv);
    expect(formatCents(t.groups.ITBIS16.itbisCents)).toBe("0.04"); // 0.25 * 0.16 = 0.04
    expect(formatCents(t.montoTotal)).toBe("0.29");
    const inv2 = must({ ...inv, lines: [{ name: "x", quantity: "1", unitPrice: "0.03", rate: "ITBIS18", kind: "BIEN" }] });
    expect(formatCents(computeTotals(inv2).groups.ITBIS18.itbisCents)).toBe("0.01"); // 0.0054 -> 0.01? no: 0.54 cent -> 1 cent
  });

  it("ITBIS is computed per group, not per line (two 0.03 lines: 0.06 * 18% = 0.01, per-line would give 0.02)", () => {
    const inv = must({
      ...sampleInvoice31,
      lines: [
        { name: "a", quantity: "1", unitPrice: "0.03", rate: "ITBIS18", kind: "BIEN" },
        { name: "b", quantity: "1", unitPrice: "0.03", rate: "ITBIS18", kind: "BIEN" },
      ],
    });
    const t = computeTotals(inv);
    expect(formatCents(t.groups.ITBIS18.baseCents)).toBe("0.06");
    expect(formatCents(t.groups.ITBIS18.itbisCents)).toBe("0.01"); // 1.08 cents -> 1
  });
});

describe("rules", () => {
  it("type 31 needs buyer RNC and name", () => {
    const inv = must({ ...sampleInvoice31, buyer: undefined });
    const codes = invoiceIssues(inv).map((i) => i.code);
    expect(codes).toContain("COMPRADOR_RNC_REQUERIDO");
    expect(codes).toContain("COMPRADOR_NOMBRE_REQUERIDO");
  });
  it("buyer ID with a bad check digit is reported", () => {
    const inv = must({ ...sampleInvoice31, buyer: { rnc: "999000023", razonSocial: "X" } });
    expect(invoiceIssues(inv).map((i) => i.code)).toContain("COMPRADOR_ID_INVALIDO");
  });
  it("credit sale needs a due date; cash must not have one", () => {
    expect(invoiceIssues(must({ ...sampleInvoice31, payment: "CREDITO" })).map((i) => i.code)).toContain("FECHA_LIMITE_REQUERIDA");
    expect(invoiceIssues(must({ ...sampleInvoice31, dueDate: "2026-12-10" })).map((i) => i.code)).toContain("FECHA_LIMITE_NO_APLICA");
  });
  it("consumer invoice at RD$250,000 needs a buyer ID, below it does not", () => {
    const line = (price: string) => [{ name: "Equipo", quantity: "1", unitPrice: price, rate: "EXENTO", kind: "BIEN" }];
    const at = must({ ...sampleInvoice32, pricesIncludeItbis: false, lines: line("250000") });
    const below = must({ ...sampleInvoice32, pricesIncludeItbis: false, lines: line("249999.99") });
    expect(invoiceIssues(at).map((i) => i.code)).toContain("CONSUMO_MAYOR_REQUIERE_ID");
    expect(invoiceIssues(below)).toEqual([]);
  });
  it("rejects unreal dates, empty names, bad numbers and unknown keys", () => {
    expect(parseInvoice({ ...sampleInvoice31, issueDate: "2026-02-30" }).ok).toBe(false);
    expect(parseInvoice({ ...sampleInvoice31, lines: [{ ...sampleInvoice31.lines[0], name: "   " }] }).ok).toBe(false);
    expect(parseInvoice({ ...sampleInvoice31, lines: [{ ...sampleInvoice31.lines[0], quantity: "-1" }] }).ok).toBe(false);
    expect(parseInvoice({ ...sampleInvoice31, lines: [{ ...sampleInvoice31.lines[0], unitPrice: "1e3" }] }).ok).toBe(false);
    expect(parseInvoice({ ...sampleInvoice31, surprise: true }).ok).toBe(false);
    expect(parseInvoice({ ...sampleInvoice31, lines: [] }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Invariant 1: line totals and ITBIS sum exactly to the invoice totals.
// ---------------------------------------------------------------------------

const xml = new XMLParser({ parseTagValue: false, isArray: (n) => n === "Item" });
const cents = (s: string | undefined): bigint => (s === undefined ? 0n : BigInt(s.replace(".", "")));

describe("PROPERTY 1: totals are exact", () => {
  it("the XML totals equal an independent recomputation, with zero difference", () => {
    fc.assert(
      fc.property(invoiceArb().chain((inv) => metaArb(inv.docType).map((meta) => ({ inv, meta }))), ({ inv, meta }) => {
        const doc = xml.parse(buildEcfXml(inv, meta)).ECF;
        const tot = doc.Encabezado.Totales;
        const items = doc.DetallesItems.Item as Array<Record<string, string>>;

        // Independent reference: integer arithmetic written differently from src/money.ts
        const micro = (q: string, p: string) => {
          const [qi = "", qf = ""] = q.split(".");
          const [pi = "", pf = ""] = p.split(".");
          return BigInt(qi + qf.padEnd(2, "0")) * BigInt(pi + pf.padEnd(4, "0"));
        };
        const lineCents = inv.lines.map((l) => (micro(l.quantity, l.unitPrice) + 5000n) / 10000n);
        const sumByRate = (rate: string) => inv.lines.reduce((a, l, i) => (l.rate === rate ? a + lineCents[i]! : a), 0n);

        // every MontoItem in the XML is the rounded product
        items.forEach((it, i) => expect(cents(it.MontoItem)).toBe(lineCents[i]));

        const base = (rate: string, pct: bigint) => {
          const s = sumByRate(rate);
          return inv.pricesIncludeItbis && pct > 0n ? (s * 100n * 2n + (100n + pct)) / (2n * (100n + pct)) : s;
        };
        const b18 = base("ITBIS18", 18n);
        const b16 = base("ITBIS16", 16n);
        const b0 = sumByRate("ITBIS0");
        const ex = sumByRate("EXENTO");
        const i18 = (b18 * 18n * 2n + 100n) / 200n;
        const i16 = (b16 * 16n * 2n + 100n) / 200n;

        expect(cents(tot.MontoGravadoI1)).toBe(inv.lines.some((l) => l.rate === "ITBIS18") ? b18 : 0n);
        expect(cents(tot.MontoGravadoI2)).toBe(inv.lines.some((l) => l.rate === "ITBIS16") ? b16 : 0n);
        expect(cents(tot.MontoGravadoI3)).toBe(inv.lines.some((l) => l.rate === "ITBIS0") ? b0 : 0n);
        expect(cents(tot.MontoExento)).toBe(inv.lines.some((l) => l.rate === "EXENTO") ? ex : 0n);
        expect(cents(tot.TotalITBIS1)).toBe(inv.lines.some((l) => l.rate === "ITBIS18") ? i18 : 0n);
        expect(cents(tot.TotalITBIS2)).toBe(inv.lines.some((l) => l.rate === "ITBIS16") ? i16 : 0n);
        // sums inside the document are exact, no tolerance
        const gravado = cents(tot.MontoGravadoI1) + cents(tot.MontoGravadoI2) + cents(tot.MontoGravadoI3);
        if (tot.MontoGravadoTotal !== undefined) expect(cents(tot.MontoGravadoTotal)).toBe(gravado);
        const itbis = cents(tot.TotalITBIS1) + cents(tot.TotalITBIS2) + cents(tot.TotalITBIS3);
        if (tot.TotalITBIS !== undefined) expect(cents(tot.TotalITBIS)).toBe(itbis);
        expect(cents(tot.MontoTotal)).toBe(gravado + cents(tot.MontoExento) + itbis);
        // without ITBIS-inclusive prices the total is lines + tax, to the cent
        if (!inv.pricesIncludeItbis) {
          const allLines = lineCents.reduce((a, c) => a + c, 0n);
          expect(cents(tot.MontoTotal)).toBe(allLines + i18 + i16);
        }
        // the payment line repeats the total
        expect(cents(doc.Encabezado.IdDoc.TablaFormasPago.FormaDePago.MontoPago)).toBe(cents(tot.MontoTotal));
      }),
      { numRuns: runs(1000) },
    );
  });
});
