import { describe, expect, it } from "vitest";
import { EngineError, issueEcf, parseEcf, sampleInvoice31, sampleInvoice32, sampleMeta, verifyEcf } from "../src";
import { ctxFor, testCert, xsds } from "./helpers";

describe("issueEcf: end-to-end deterministic pipeline", () => {
  it("issues type 31 and 32: XSD-valid, verified, round-trips, QR variant", async () => {
    const a = await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31)));
    expect(a.xsd.valid).toBe(true);
    expect(a.verification.status).toBe("valid");
    expect(a.qrVariant).toBe("ecf");
    expect(parseEcf(a.xml).invoice).toEqual(sampleInvoice31);
    expect((await verifyEcf(a.xml, { xsd: xsds, pinnedCertificatePem: testCert().certificatePem })).status).toBe("valid");

    const b = await issueEcf(sampleInvoice32, ctxFor(sampleMeta(32)));
    expect(b.xsd.valid).toBe(true);
    expect(b.qrVariant).toBe("rfce");
    expect(b.xml).not.toContain("FechaVencimientoSecuencia");
  });

  it("refuses invalid invoices with a Spanish message and no ticket", async () => {
    await expect(issueEcf({ ...sampleInvoice31, buyer: undefined }, ctxFor(sampleMeta(31)))).rejects.toBeInstanceOf(EngineError);
    await expect(issueEcf({ ...sampleInvoice31, lines: [] }, ctxFor(sampleMeta(31)))).rejects.toThrow(/al menos un artículo/);
    await expect(issueEcf(sampleInvoice31, ctxFor(sampleMeta(32)))).rejects.toThrow(/e-NCF/);
  });

  it("a pinned certificate that differs is rejected", async () => {
    const a = await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31)));
    const other = (await import("../src")).generateTestCertificate(new Date("2026-12-01T00:00:00Z"));
    expect((await verifyEcf(a.xml, { xsd: xsds, pinnedCertificatePem: other.certificatePem })).status).toBe("invalid");
  });
});
