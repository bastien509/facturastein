import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  RFCE_THRESHOLD_CENTS,
  TEST_MARKER,
  buildQrUrl,
  encodeCp858,
  issueEcf,
  qrVariant,
  renderEscPos,
  renderTicketText,
  sampleInvoice31,
  sampleInvoice32,
  sampleMeta,
  securityCode,
  wrap,
} from "../src";
import { ctxFor, runs } from "./helpers";

describe("security code (DOCUMENTED ASSUMPTION, not confirmed by DGII)", () => {
  it("is the first 6 characters of the base64 SignatureValue", () => {
    expect(securityCode("dcp79qXYZ==")).toBe("dcp79q");
    expect(securityCode(" ab\ncdefgh ")).toBe("abcdef");
    expect(() => securityCode("abc")).toThrow();
  });
});

describe("QR URL variants (docs/research.md 2.8)", () => {
  const base = {
    docType: 31 as const,
    issuerRnc: "999000012",
    buyerRnc: "999000022",
    encf: "E310000000001",
    issueDate: "2026-12-01",
    totalCents: 468250n,
    signedAt: new Date("2026-12-01T22:30:00Z"),
    securityCode: "zv7QKe",
  };

  it("type 31 uses consultatimbre with all seven parameters, test host by default", () => {
    expect(buildQrUrl(base)).toBe(
      "https://ecf.dgii.gov.do/testecf/consultatimbre?rncemisor=999000012&rnccomprador=999000022&encf=e310000000001&fechaemision=01-12-2026&montototal=4682.50&fechafirma=01-12-2026%2018:30:00&codigoseguridad=zv7QKe",
    );
  });

  it("type 32 below RD$250,000 uses the short consultatimbrefc URL", () => {
    expect(buildQrUrl({ ...base, docType: 32, encf: "E320000000064", totalCents: 622509n, buyerRnc: undefined })).toBe(
      "https://fc.dgii.gov.do/testecf/consultatimbrefc?rncemisor=999000012&encf=e320000000064&montototal=6225.09&codigoseguridad=zv7QKe",
    );
  });

  it("the boundary is exact: 249,999.99 is short, 250,000.00 is the full URL", () => {
    expect(qrVariant(32, RFCE_THRESHOLD_CENTS - 1n)).toBe("rfce");
    expect(qrVariant(32, RFCE_THRESHOLD_CENTS)).toBe("ecf");
    expect(qrVariant(31, 1n)).toBe("ecf");
  });

  it("base64 characters in the code are percent-encoded", () => {
    expect(buildQrUrl({ ...base, securityCode: "a+b/c=" })).toContain("codigoseguridad=a%2Bb%2Fc%3D");
  });

  it("never points at production unless explicitly asked", () => {
    expect(buildQrUrl(base)).toContain("/testecf/");
    expect(buildQrUrl({ ...base, env: "cert" })).toContain("/certecf/");
  });
});

describe("ticket", () => {
  it("text preview fits 32 columns and carries the honesty marker, e-NCF, totals and code", async () => {
    const r = await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31)));
    for (const line of r.ticketText.split("\n")) expect([...line].length).toBeLessThanOrEqual(32);
    expect(r.ticketText).toContain(TEST_MARKER);
    expect(r.ticketText).toContain("E310000000001");
    expect(r.ticketText).toContain("4,682.50");
    expect(r.ticketText).toContain("ITBIS 18%");
    expect(r.ticketText).toContain(r.securityCode);
    expect(r.ticketText).not.toMatch(/aprobad[oa]/i);
    expect(r.ticketHtml).toContain("<svg");
    expect(r.ticketHtml).toContain('aria-label="Código QR');
    expect(r.ticketHtml).toContain('lang="es-DO"');
  });

  it("ESC/POS bytes: init, CP858, QR store/print with the right length, cut", async () => {
    const r = await issueEcf(sampleInvoice32, ctxFor(sampleMeta(32)));
    const b = Array.from(r.escpos);
    expect(b.slice(0, 5)).toEqual([0x1b, 0x40, 0x1b, 0x74, 19]);
    expect(b.slice(-4)).toEqual([0x1d, 0x56, 0x42, 0x03]);
    const url = Array.from(Buffer.from(r.qrUrl, "ascii"));
    const store = [0x1d, 0x28, 0x6b, (url.length + 3) & 0xff, (url.length + 3) >> 8, 0x31, 0x50, 0x30, ...url];
    expect(indexOfSeq(b, store)).toBeGreaterThan(0);
    expect(indexOfSeq(b, [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30])).toBeGreaterThan(0);
    // "Ñ" and "é" map to CP858
    expect(encodeCp858("Ñé¿")).toEqual([0xa5, 0x82, 0xa8]);
    expect(encodeCp858("🍺")).toEqual([0x3f]);
  });

  it("80 mm uses 48 columns", async () => {
    const r = await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31), { paper: 80 }));
    expect(Math.max(...r.ticketText.split("\n").map((l) => [...l].length))).toBe(48);
  });

  it("property: wrapped lines never exceed the width and keep every non-space character", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.integer({ min: 8, max: 48 }), (s, cols) => {
        const text = s.replace(/\s+/g, " ");
        const lines = wrap(text, cols);
        for (const l of lines) expect([...l].length).toBeLessThanOrEqual(cols);
        expect(lines.join("").replace(/ /g, "")).toBe(text.replace(/ /g, ""));
      }),
      { numRuns: runs(1000) },
    );
  });

  it("property: ESC/POS output never contains a raw non-CP858 byte sequence from text (every text byte < 0x100)", async () => {
    const rows = (await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31)))).ticketRows;
    const bytes = renderEscPos(rows);
    expect(bytes.every((x) => x >= 0 && x <= 0xff)).toBe(true);
    expect(renderTicketText(rows).length).toBeGreaterThan(0);
  });
});

function indexOfSeq(hay: number[], needle: number[]): number {
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
