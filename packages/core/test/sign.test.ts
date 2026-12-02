import { describe, expect, it } from "vitest";
import fc from "fast-check";
import forge from "node-forge";
import { DOMParser } from "@xmldom/xmldom";
import { C14nCanonicalization } from "xml-crypto";
import {
  DSIG,
  EngineError,
  buildEcfXml,
  certificateSubject,
  generateTestCertificate,
  isTestCertificate,
  sampleInvoice31,
  sampleInvoice32,
  sampleMeta,
  signEcf,
  tamperMontoTotal,
  verifyEcf,
  verifyEcfBatch,
} from "../src";
import { invoiceArb, metaArb, runs, testCert, xsds } from "./helpers";

const sign = (x: string) => signEcf(x, testCert());
const sample = () => sign(buildEcfXml(sampleInvoice31, sampleMeta(31)));
const verify = (x: string) => verifyEcf(x, { xsd: xsds });

/** Canonical form of a whole document, to decide if a mutation changed anything XMLDSig can see. */
function canon(xml: string): string | undefined {
  try {
    const fail = () => {
      throw new Error("parse");
    };
    const doc = new DOMParser({ errorHandler: { warning: fail, error: fail, fatalError: fail } }).parseFromString(xml, "text/xml");
    return new C14nCanonicalization().process(doc.documentElement as unknown as Node, {});
  } catch {
    return undefined;
  }
}

/** A certificate with the same key as the test one, but no TEST in the subject. */
function nonTestCertificate() {
  const real = generateTestCertificate(new Date("2026-12-01T00:00:00Z"));
  const cert = forge.pki.certificateFromPem(real.certificatePem);
  const key = forge.pki.privateKeyFromPem(real.privateKeyPem);
  cert.setSubject([{ name: "commonName", value: "Colmado Ejemplo SRL" }]);
  cert.setIssuer([{ name: "commonName", value: "Colmado Ejemplo SRL" }]);
  cert.sign(key, forge.md.sha256.create());
  return { privateKeyPem: real.privateKeyPem, certificatePem: forge.pki.certificateToPem(cert) };
}

describe("signing: structure required by DGII (docs/research.md 2.7)", () => {
  const x = sample();
  it("has the exact algorithms, an empty URI and the signature as last child of ECF", () => {
    expect(x).toContain(`<Signature xmlns="${DSIG.ns}">`);
    expect(x).toContain(`<CanonicalizationMethod Algorithm="${DSIG.c14n}"/>`);
    expect(x).toContain(`<SignatureMethod Algorithm="${DSIG.rsaSha256}"/>`);
    expect(x).toContain('<Reference URI="">');
    expect(x).toContain(`<Transform Algorithm="${DSIG.enveloped}"/>`);
    expect(x).toContain(`<DigestMethod Algorithm="${DSIG.sha256}"/>`);
    expect(x).toContain("<X509Certificate>");
    expect(x.endsWith("</Signature></ECF>")).toBe(true);
    expect(x).not.toMatch(/<ECF[^>]*\sId=/);
  });
  it("verifies (well-formed + structure + certificate + RSA + XSD), and exposes the signature value", async () => {
    const v = await verify(x);
    expect(v.status).toBe("valid");
    expect(v.certificateTrust).toBe("test-self-signed");
    expect(v.signatureValue).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
  it("tampering with the total (the demo button) breaks verification", async () => {
    const bad = tamperMontoTotal(x);
    expect(bad).not.toBe(x);
    expect((await verify(bad)).status).toBe("invalid");
  });
});

describe("certificate policy is a test-mode setting", () => {
  it("test mode (default) refuses to sign with a certificate that is not marked TEST", () => {
    const other = nonTestCertificate();
    expect(isTestCertificate(other.certificatePem)).toBe(false);
    expect(() => signEcf(buildEcfXml(sampleInvoice31, sampleMeta(31)), other)).toThrow(EngineError);
    expect(certificateSubject(testCert().certificatePem)).toContain("TEST");
  });
  it("test mode refuses to verify a non-TEST certificate; testMode:false accepts it but says the chain was not checked", async () => {
    const other = nonTestCertificate();
    const x = signEcf(buildEcfXml(sampleInvoice31, sampleMeta(31)), other, { testMode: false });
    expect((await verifyEcf(x, { xsd: xsds })).status).toBe("invalid");
    const v = await verifyEcf(x, { xsd: xsds, testMode: false });
    expect(v.status).toBe("valid");
    expect(v.certificateTrust).toBe("chain-not-checked");
  });
  it("a pinned certificate must match", async () => {
    const x = sample();
    expect((await verifyEcf(x, { xsd: xsds, pinnedCertificatePem: testCert().certificatePem })).certificateTrust).toBe("pinned");
    const other = generateTestCertificate(new Date("2026-12-01T00:00:00Z"));
    expect((await verifyEcf(x, { xsd: xsds, pinnedCertificatePem: other.certificatePem })).status).toBe("invalid");
  });
});

describe("verification refuses signatures that do not cover the whole document", () => {
  const x = sample();
  it("rejects a second signature, a moved signature, and weakened algorithms", async () => {
    const sig = /<Signature[\s\S]*<\/Signature>/.exec(x)![0];
    expect((await verify(x.replace("</ECF>", `${sig}</ECF>`))).status).toBe("malformed");
    expect((await verify(x.replace(sig, "").replace("<Encabezado>", `${sig}<Encabezado>`))).status).toBe("malformed");
    expect((await verify(x.replace(DSIG.rsaSha256, "http://www.w3.org/2000/09/xmldsig#rsa-sha1"))).status).toBe("invalid");
    expect((await verify(x.replace(DSIG.sha256, "http://www.w3.org/2000/09/xmldsig#sha1"))).status).toBe("invalid");
    expect((await verify(x.replace('URI=""', 'URI="#x"'))).status).toBe("invalid");
    expect((await verify(x.replace(`<Transform Algorithm="${DSIG.enveloped}"/>`, ""))).status).toBe("invalid");
    expect((await verify(x.replace(/<Signature[\s\S]*<\/Signature>/, ""))).status).toBe("malformed");
    expect((await verify("<ECF><unclosed>")).status).toBe("malformed");
    expect((await verify("")).status).toBe("malformed");
  });
  it("a correctly signed document that breaks the XSD is not valid", async () => {
    // Sign a document with a wrong enum value: the signature is genuine, the schema says no.
    const bad = sign(buildEcfXml(sampleInvoice31, sampleMeta(31)).replace("<TipoIngresos>01<", "<TipoIngresos>99<"));
    const v = await verify(bad);
    expect(v.status).toBe("invalid");
    expect(v.xsdErrors?.join(" ")).toMatch(/TipoIngresos/);
  });
});

describe("PROPERTY 3a: sign then verify always succeeds", () => {
  it("1000 generated invoices of both types (batched XSD stage)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(invoiceArb().chain((inv) => metaArb(inv.docType).map((meta) => ({ inv, meta }))), { minLength: 10, maxLength: 10 }),
        async (cases) => {
          const docs = cases.map(({ inv, meta }) => sign(buildEcfXml(inv, meta)));
          const res = await verifyEcfBatch(docs, { xsd: xsds });
          const bad = res.findIndex((r) => r.status !== "valid");
          if (bad >= 0) throw new Error(`doc ${bad}: ${res[bad]!.status} ${res[bad]!.reason} ${res[bad]!.xsdErrors?.join(" | ") ?? ""}`);
        },
      ),
      { numRuns: Math.ceil(runs(1000) / 10) },
    );
  }, 180_000); // full 1000 runs take ~40 s alone; under a busy machine they passed 60 s once (2026-12-01)
});

// ---------------------------------------------------------------------------
// PROPERTY 3b: changing any single byte of the signed document breaks verification.
// Honest scope: a change that XML canonicalization cannot see (same canonical form) is not a change of
// the signed content. Any such case is listed by the test; so far there are none.
// ---------------------------------------------------------------------------

function flip(buf: Buffer, i: number, mask: number): string {
  const copy = Buffer.from(buf);
  copy[i] = copy[i]! ^ mask;
  return copy.toString("utf8");
}

describe("PROPERTY 3b: changing any single byte breaks verification", () => {
  it("exhaustive: every byte of a signed type 31 and type 32 document, bit 0 flipped", async () => {
    for (const x of [sample(), sign(buildEcfXml(sampleInvoice32, sampleMeta(32)))]) {
      const buf = Buffer.from(x, "utf8");
      const mutations = Array.from({ length: buf.length }, (_, i) => flip(buf, i, 0x01));
      const res = await verifyEcfBatch(mutations, { xsd: xsds });
      const stillValid = res.flatMap((r, i) => (r.status === "valid" ? [i] : []));
      const context = stillValid.map((i) => `${i}:${JSON.stringify(x.slice(Math.max(0, i - 20), i + 20))} canon-same=${canon(mutations[i]!) === canon(x)}`);
      expect(context, `byte positions that still verified:\n${context.join("\n")}`).toEqual([]);
    }
  });

  it("random byte, random non-zero mask, random invoices", async () => {
    await fc.assert(
      fc.asyncProperty(
        invoiceArb().chain((inv) => metaArb(inv.docType).map((meta) => ({ inv, meta }))),
        fc.nat(),
        fc.integer({ min: 1, max: 255 }),
        async ({ inv, meta }, pos, mask) => {
          const x = sign(buildEcfXml(inv, meta));
          const buf = Buffer.from(x, "utf8");
          const i = pos % buf.length;
          const m = flip(buf, i, mask);
          const v = await verify(m);
          // Only allowed survivor: a change canonical XML cannot see (for example a space inside a tag
          // turned into a tab). Anything that changes the canonical content must fail.
          if (v.status === "valid" && canon(m) !== canon(x)) {
            throw new Error(`byte ${i} (mask ${mask}) changed the content but still verified: ${JSON.stringify(m.slice(Math.max(0, i - 40), i + 40))}`);
          }
        },
      ),
      { numRuns: runs(1000) },
    );
  });

  it("changing a value inside the document (digit, letter, marker, e-NCF) always fails", async () => {
    const x = sign(buildEcfXml(sampleInvoice32, sampleMeta(32)));
    for (const [from, to] of [["236", "237"], ["Aceite", "Aceito"], ["<CantidadItem>2<", "<CantidadItem>3<"], ["PRUEBA - NO ENVIADO", "PRUEBA - ENVIADO"], ["E320000000001", "E320000000002"]] as const) {
      expect(x).toContain(from);
      expect((await verify(x.replace(from, to))).status).toBe("invalid");
    }
  });
});
