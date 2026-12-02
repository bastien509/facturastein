/**
 * Regression tests for bugs found by tests. One test per bug, with the minimized case.
 * Each one has a matching entry in docs/kiro-journal.md (Step 2).
 */
import { describe, expect, it } from "vitest";
import { buildEcfXml, issueEcf, parseEcf, parseInvoice, sampleInvoice31, sampleMeta, signEcf, verifyEcf } from "../src";
import { ctxFor, testCert, xsds } from "./helpers";

const signedSample = () => signEcf(buildEcfXml(sampleInvoice31, sampleMeta(31)), testCert());

describe("regressions", () => {
  it("BUG-1 (PROPERTY 3b, byte flip): a changed byte inside <X509Certificate> must not verify", async () => {
    // Shrunk counterexample (seed 1223435302): flipping bit 0 of one byte inside the base64 certificate.
    // KeyInfo is outside the signed reference and the damaged certificate still gave a usable RSA key.
    const x = signedSample();
    const i = x.indexOf("<X509Certificate>") + "<X509Certificate>".length + 30;
    const buf = Buffer.from(x, "utf8");
    buf[i] = buf[i]! ^ 0x01;
    const mutated = buf.toString("utf8");
    expect(mutated).not.toBe(x);
    expect((await verifyEcf(mutated, { xsd: xsds })).status).not.toBe("valid");
  });

  it('BUG-A (PROPERTY 3b, exhaustive byte flip): "</Signature>" turned into "=/Signature>" must not verify', async () => {
    // Found at byte 3849 of the signed sample: '<' (0x3C) with bit 0 flipped is '=' (0x3D). The document is
    // no longer well-formed, but the lenient parser accepted it and the signature never covers that tag.
    const x = signedSample();
    const at = x.lastIndexOf("</Signature>");
    const mutated = `${x.slice(0, at)}=${x.slice(at + 1)}`;
    expect(mutated.endsWith("=/Signature></ECF>")).toBe(true);
    const v = await verifyEcf(mutated, { xsd: xsds });
    expect(v.status).toBe("malformed");
    expect(v.reason).toMatch(/mal formado/);
  });

  it("BUG-A, same class: the XML declaration is outside the signature, so only ours is accepted", async () => {
    const x = signedSample();
    expect((await verifyEcf(x.replace('version="1.0"', 'version="1.1"'), { xsd: xsds })).status).toBe("malformed");
    expect((await verifyEcf(x.replace('encoding="UTF-8"', 'encoding="UTF-9"'), { xsd: xsds })).status).toBe("malformed");
    expect((await verifyEcf(x, { xsd: xsds })).status).toBe("valid");
  });

  it('BUG-B (issue.test.ts round trip): unitPrice "1850.50" must come back as "1850.50", not "1850.5"', async () => {
    const r = await issueEcf(sampleInvoice31, ctxFor(sampleMeta(31)));
    expect(r.xml).toContain("<PrecioUnitarioItem>1850.50</PrecioUnitarioItem>");
    const back = parseEcf(r.xml).invoice;
    expect(back.lines[1]!.unitPrice).toBe("1850.50");
    expect(back).toEqual(sampleInvoice31);
    // the schema keeps decimals as written
    const p = parseInvoice(sampleInvoice31);
    expect(p.ok && p.value.lines[1]!.unitPrice).toBe("1850.50");
  });

  it("BUG-B, same class: no value conversion anywhere in the parser (leading zeros, trailing zeros)", () => {
    const inv = { ...sampleInvoice31, issuer: { ...sampleInvoice31.issuer, rnc: "000000002" }, lines: [{ name: "007", quantity: "1.10", unitPrice: "0.5000", rate: "ITBIS18", kind: "BIEN" }] } as typeof sampleInvoice31;
    const back = parseEcf(buildEcfXml(inv, sampleMeta(31))).invoice;
    expect(back.issuer.rnc).toBe("000000002");
    expect(back.lines[0]).toEqual(inv.lines[0]);
  });
});

describe("Step 3 regression: issue date is the Dominican calendar date, not UTC", () => {
  it("20:23 on 1 Dec in Santo Domingo (00:23 UTC on 2 Dec) is 2026-12-01", async () => {
    const { drIsoDate } = await import("../src");
    expect(drIsoDate(new Date("2026-12-02T00:23:50Z"))).toBe("2026-12-01");
    expect(drIsoDate(new Date("2026-12-01T04:00:00Z"))).toBe("2026-12-01"); // midnight in Santo Domingo
    expect(drIsoDate(new Date("2026-12-01T03:59:59Z"))).toBe("2026-11-30");
  });
});
