import { DOMParser } from "@xmldom/xmldom";
import { XMLValidator } from "fast-xml-parser";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { isTestCertificate, pemBody, pemFromBody } from "./cert";
import { EngineError } from "./errors";
import type { DocType } from "./invoice";
import { validateEcfBatch, type XsdSchemas } from "./xsd";

/** Algorithms required by DGII (docs/research.md 2.7, Firmado de e-CF.pdf). */
export const DSIG = {
  ns: "http://www.w3.org/2000/09/xmldsig#",
  c14n: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  rsaSha256: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
  sha256: "http://www.w3.org/2001/04/xmlenc#sha256",
  enveloped: "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
} as const;

export interface SigningMaterial {
  privateKeyPem: string;
  certificatePem: string;
}

/**
 * Certificate policy.
 *
 * testMode = true (the default, and the only mode this project uses): the certificate must be
 * self-signed with a valid signature and its subject must contain "TEST". This is a TEST-MODE SETTING,
 * not a rule of the e-CF format.
 *
 * testMode = false: those two checks are skipped and the result says certificateTrust "chain-not-checked".
 * A production verifier would instead validate the certificate chain against the certificate
 * authorities DGII accepts, plus validity dates and revocation. That is OUT OF SCOPE here: we only ever
 * sign with a generated test certificate and send nothing to DGII (product.md honesty rule).
 */
export interface CertificatePolicy {
  testMode?: boolean;
}

/**
 * Enveloped XMLDSig over the whole document: Reference URI="", enveloped-signature transform,
 * c14n 1.0, rsa-sha256, digest sha256, X509Certificate in KeyInfo; <Signature> is appended as the
 * last child of <ECF>. In test mode (default) refuses certificates whose subject lacks "TEST".
 */
export function signEcf(xml: string, material: SigningMaterial, policy: CertificatePolicy = {}): string {
  if ((policy.testMode ?? true) && !isTestCertificate(material.certificatePem)) {
    throw new EngineError("CERT_NO_ES_DE_PRUEBA", "En modo de prueba solo se firma con certificados de prueba (el nombre debe contener TEST).");
  }
  const sig = new SignedXml({
    privateKey: material.privateKeyPem,
    publicCert: material.certificatePem,
    signatureAlgorithm: DSIG.rsaSha256,
    canonicalizationAlgorithm: DSIG.c14n,
  });
  sig.addReference({
    xpath: "/*",
    isEmptyUri: true, // URI="" and no Id attribute on <ECF> (the XSD allows no attributes there)
    transforms: [DSIG.enveloped],
    digestAlgorithm: DSIG.sha256,
  });
  sig.computeSignature(xml, { location: { reference: "/*", action: "append" } });
  return sig.getSignedXml();
}

export type VerifyStatus = "valid" | "invalid" | "malformed";

export interface VerifyResult {
  status: VerifyStatus;
  reason: string;
  /** e-CF type read from the document, when readable. */
  docType?: DocType;
  /** Base64 text of <SignatureValue>, when the structure could be read. */
  signatureValue?: string;
  /** PEM of the certificate embedded in KeyInfo, when present. */
  certificatePem?: string;
  certificateTrust?: "test-self-signed" | "pinned" | "chain-not-checked";
  /** XSD errors, when the XSD stage ran and failed. */
  xsdErrors?: string[];
}

export interface VerifyOptions extends CertificatePolicy {
  /** Official schemas. Required: a document is only "valid" if it also passes the XSD. */
  xsd: XsdSchemas;
  /** If set, the embedded certificate must be byte-identical to this one (PEM). */
  pinnedCertificatePem?: string;
}

class StrictParseError extends Error {}

/**
 * Two strict parsers. BUG A (Step 2): a flipped byte turned the closing "</Signature>" into
 * "=/Signature>"; xmldom accepted the broken document and xml-crypto said the signature was valid,
 * because that closing tag is not part of the signed content. fast-xml-parser's XMLValidator rejects
 * mismatched or unclosed tags, so it runs first; xmldom runs with every warning treated as an error.
 * libxml2 (in the XSD stage) is a third, independent well-formedness check.
 */
function strictParse(xml: string): Document {
  // The XML declaration is outside canonical XML, so the signature cannot protect it. Accept only the one
  // we write (or none): this closes the "version 1.0 -> 1.1" and "UTF-8 -> UTF-9" byte flips.
  if (xml.startsWith("<?xml") && !/^<\?xml version="1\.0" encoding="(UTF-8|utf-8)"\?>/.test(xml)) {
    throw new StrictParseError('La declaración XML debe ser <?xml version="1.0" encoding="UTF-8"?>');
  }
  const wf = XMLValidator.validate(xml, { allowBooleanAttributes: false });
  if (wf !== true) throw new StrictParseError(`${wf.err.msg} (línea ${wf.err.line}, columna ${wf.err.col})`);
  const fail = (m: string) => {
    throw new StrictParseError(m);
  };
  return new DOMParser({ errorHandler: { warning: fail, error: fail, fatalError: fail } }).parseFromString(xml, "text/xml");
}

function childElements(node: Element): Element[] {
  const out: Element[] = [];
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) out.push(c as Element);
  return out;
}

const isDsig = (e: Element, local: string) => e.localName === local && e.namespaceURI === DSIG.ns;

/** Canonical base64 only: decode and re-encode must give the same text (ignoring line breaks). */
function canonicalBase64(text: string): boolean {
  const t = text.replace(/\s+/g, "");
  if (t.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return false;
  return Buffer.from(t, "base64").toString("base64") === t;
}

/**
 * KeyInfo is NOT covered by the signature (the Reference covers the document minus the Signature
 * element), so a changed byte inside the embedded certificate does not break the RSA check by itself.
 * Found by the byte-flip property test (journal, Step 2). The certificate is therefore bound separately:
 * it must re-encode to the same bytes, optionally equal a pinned certificate, and in test mode be
 * self-signed with a valid signature and carry TEST in its subject.
 */
function certificateCheck(pem: string, body: string, opts: VerifyOptions): { problem?: string; trust?: VerifyResult["certificateTrust"] } {
  try {
    const cert = forge.pki.certificateFromPem(pem);
    if (pemBody(forge.pki.certificateToPem(cert)) !== body) return { problem: "El certificado no está en codificación canónica." };
    if (opts.pinnedCertificatePem !== undefined && pemBody(opts.pinnedCertificatePem) !== body) return { problem: "El certificado no es el esperado." };
    if (opts.testMode ?? true) {
      if (!cert.verify(cert)) return { problem: "El certificado no es autofirmado o su firma no coincide." };
      if (!isTestCertificate(pem)) return { problem: "El certificado no es un certificado de prueba (TEST)." };
      return { trust: opts.pinnedCertificatePem !== undefined ? "pinned" : "test-self-signed" };
    }
    return { trust: opts.pinnedCertificatePem !== undefined ? "pinned" : "chain-not-checked" };
  } catch {
    return { problem: "El certificado no se puede leer." };
  }
}

/**
 * Without a pinned certificate, "valid" only means the document matches the certificate it carries.
 * Anyone can make a self-signed certificate with TEST in its subject, edit an invoice and re-sign it,
 * so the reason must not claim the document is unchanged (security pass 2026-12-02).
 */
export const VALID_REASON: Record<NonNullable<VerifyResult["certificateTrust"]>, string> = {
  pinned: "La firma es válida y el documento no cambió.",
  "test-self-signed":
    "La firma coincide con el certificado de prueba que trae el documento, pero ese certificado no se comparó con uno conocido: no prueba quién firmó.",
  "chain-not-checked":
    "La firma coincide con el certificado que trae el documento, pero no se revisó su cadena de confianza: no prueba quién firmó.",
};

/**
 * Stage 1 (synchronous): strict well-formedness, exact DGII signature structure, certificate binding,
 * RSA signature check. A "valid" here is provisional: verifyEcf/verifyEcfBatch add the XSD stage.
 */
function verifySignatureStage(xml: string, opts: VerifyOptions): VerifyResult {
  let doc: Document;
  try {
    doc = strictParse(xml);
  } catch (e) {
    return { status: "malformed", reason: `XML mal formado: ${(e as Error).message.split("\n")[0]}` };
  }
  const root = doc.documentElement;
  if (!root || root.localName !== "ECF" || root.namespaceURI) return { status: "malformed", reason: "La raíz no es ECF." };

  const kids = childElements(root);
  const tipo = childElements(kids.find((k) => k.localName === "Encabezado") ?? root)
    .flatMap((k) => (k.localName === "IdDoc" ? childElements(k) : []))
    .find((k) => k.localName === "TipoeCF")?.textContent;
  const docType: DocType | undefined = tipo === "31" ? 31 : tipo === "32" ? 32 : undefined;
  if (docType === undefined) return { status: "malformed", reason: "El documento no es un e-CF tipo 31 o 32." };

  const sigs = kids.filter((k) => isDsig(k, "Signature"));
  if (sigs.length !== 1 || kids[kids.length - 1] !== sigs[0]) {
    return { status: "malformed", reason: "Debe haber una sola firma, como último elemento de ECF.", docType };
  }
  const signature = sigs[0]!;
  const sKids = childElements(signature);
  const signedInfo = sKids.find((k) => isDsig(k, "SignedInfo"));
  const sigValueEl = sKids.find((k) => isDsig(k, "SignatureValue"));
  const keyInfo = sKids.find((k) => isDsig(k, "KeyInfo"));
  if (!signedInfo || !sigValueEl || !keyInfo || sKids.length !== 3) return { status: "malformed", reason: "La firma no tiene la estructura esperada.", docType };

  const si = childElements(signedInfo);
  const c14n = si.find((k) => isDsig(k, "CanonicalizationMethod"));
  const method = si.find((k) => isDsig(k, "SignatureMethod"));
  const refs = si.filter((k) => isDsig(k, "Reference"));
  if (c14n?.getAttribute("Algorithm") !== DSIG.c14n) return { status: "invalid", reason: "Canonicalización distinta a la exigida por la DGII.", docType };
  if (method?.getAttribute("Algorithm") !== DSIG.rsaSha256) return { status: "invalid", reason: "Método de firma distinto a RSA-SHA256.", docType };
  if (refs.length !== 1) return { status: "invalid", reason: "La firma debe tener una sola referencia.", docType };
  const ref = refs[0]!;
  if (ref.getAttribute("URI") !== "") return { status: "invalid", reason: 'La referencia debe tener URI="" (todo el documento).', docType };
  const refKids = childElements(ref);
  const transforms = refKids.find((k) => isDsig(k, "Transforms"));
  const tList = transforms ? childElements(transforms) : [];
  if (tList.length !== 1 || tList[0]!.getAttribute("Algorithm") !== DSIG.enveloped) {
    return { status: "invalid", reason: "La única transformación debe ser enveloped-signature.", docType };
  }
  const digestMethod = refKids.find((k) => isDsig(k, "DigestMethod"));
  const digestValue = refKids.find((k) => isDsig(k, "DigestValue"));
  if (digestMethod?.getAttribute("Algorithm") !== DSIG.sha256 || !digestValue) return { status: "invalid", reason: "El digest debe ser SHA-256.", docType };

  const signatureValue = (sigValueEl.textContent ?? "").replace(/\s+/g, "");
  if (!canonicalBase64(signatureValue) || !canonicalBase64(digestValue.textContent ?? "")) {
    return { status: "invalid", reason: "SignatureValue o DigestValue no están en base64 canónico.", signatureValue, docType };
  }

  const x509 = childElements(keyInfo).flatMap((k) => (isDsig(k, "X509Data") ? childElements(k) : [])).find((k) => isDsig(k, "X509Certificate"));
  const body = (x509?.textContent ?? "").replace(/\s+/g, "");
  if (!body || !canonicalBase64(body)) return { status: "malformed", reason: "Falta el certificado en KeyInfo.", signatureValue, docType };
  const certificatePem = pemFromBody(body);

  const cert = certificateCheck(certificatePem, body, opts);
  if (cert.problem !== undefined) return { status: "invalid", reason: cert.problem, signatureValue, certificatePem, docType };

  try {
    const v = new SignedXml({ publicCert: certificatePem });
    v.loadSignature(signature.toString());
    const ok = v.checkSignature(xml);
    return ok
      ? { status: "valid", reason: VALID_REASON[cert.trust ?? "chain-not-checked"], signatureValue, certificatePem, certificateTrust: cert.trust, docType }
      : { status: "invalid", reason: "La firma no coincide: el documento cambió o la firma no es de este certificado.", signatureValue, certificatePem, docType };
  } catch (e) {
    return { status: "invalid", reason: `La firma no se pudo verificar: ${(e as Error).message.split("\n")[0]}`, signatureValue, certificatePem, docType };
  }
}

/**
 * Full verification of many documents. A document is "valid" only if ALL of these hold:
 *  1. strictly well-formed XML (two strict parsers),
 *  2. exact DGII signature structure, certificate binding, RSA signature check,
 *  3. the official XSD for its type accepts it (libxml2; also a third well-formedness check).
 * Stage 3 runs last and only for documents that passed 1-2 (it is the slow one), batched per type.
 */
export async function verifyEcfBatch(docs: string[], opts: VerifyOptions): Promise<VerifyResult[]> {
  const results = docs.map((d) => verifySignatureStage(d, opts));
  for (const type of [31, 32] as const) {
    const idx = results.flatMap((r, i) => (r.status === "valid" && r.docType === type ? [i] : []));
    if (idx.length === 0) continue;
    const xsd = await validateEcfBatch(idx.map((i) => docs[i]!), type, opts.xsd);
    idx.forEach((docIndex, k) => {
      const x = xsd[k]!;
      if (!x.valid) {
        results[docIndex] = { ...results[docIndex]!, status: "invalid", reason: "La firma coincide, pero el documento no cumple el esquema oficial (XSD).", certificateTrust: undefined, xsdErrors: x.errors };
      }
    });
  }
  return results;
}

export async function verifyEcf(xml: string, opts: VerifyOptions): Promise<VerifyResult> {
  return (await verifyEcfBatch([xml], opts))[0]!;
}

/**
 * Demo helper for the "Alterar un byte" button: changes one digit of MontoTotal in the signed XML,
 * leaving the signature untouched, so verifyEcf must fail.
 */
export function tamperMontoTotal(signedXml: string): string {
  const re = /(<MontoTotal>)(\d)/;
  if (!re.test(signedXml)) throw new EngineError("SIN_MONTO_TOTAL", "No se encontró MontoTotal.");
  return signedXml.replace(re, (_m, tag: string, d: string) => `${tag}${(Number(d) + 1) % 10}`);
}
