import { formatDgiiDateTime, isoToDgii } from "./dates";
import type { DocType } from "./invoice";
import { formatCents } from "./money";

/**
 * Security code printed under the QR.
 *
 * DOCUMENTED ASSUMPTION, NOT CONFIRMED BY DGII (docs/research.md 2.8): DGII documents say "the first
 * six digits of the hash generated in the SignatureValue" and never define the hash. We take the
 * first 6 characters of the base64 text of <SignatureValue>. Keep this the only place that decides it.
 */
export function securityCode(signatureValueBase64: string): string {
  const t = signatureValueBase64.replace(/\s+/g, "");
  if (t.length < 6) throw new RangeError("SignatureValue is too short");
  return t.slice(0, 6);
}

export type QrEnv = "test" | "cert" | "prod";
const ENV_PATH: Record<QrEnv, string> = { test: "testecf", cert: "certecf", prod: "ecf" };

/** Consumer invoices strictly below this total use the short QR (RFCE flow), research.md 2.8. */
export const RFCE_THRESHOLD_CENTS = 25_000_000n;

export interface QrInput {
  env?: QrEnv; // default "test": we never point at certification or production
  docType: DocType;
  issuerRnc: string;
  buyerRnc?: string;
  encf: string;
  issueDate: string; // ISO
  totalCents: bigint;
  signedAt: Date;
  securityCode: string;
}

export type QrVariant = "ecf" | "rfce";

export function qrVariant(docType: DocType, totalCents: bigint): QrVariant {
  return docType === 32 && totalCents < RFCE_THRESHOLD_CENTS ? "rfce" : "ecf";
}

const enc = encodeURIComponent;

/**
 * Query values follow DGII's examples (Descripción Técnica PDF p.40-43): lower-case names, e-NCF in
 * lower case, dates dd-MM-yyyy, FechaFirma with the space as %20, amount with two decimals.
 * The security code is percent-encoded because base64 can contain "+" and "/".
 */
export function buildQrUrl(i: QrInput): string {
  const env = ENV_PATH[i.env ?? "test"];
  const encf = enc(i.encf.toLowerCase());
  const total = formatCents(i.totalCents);
  if (qrVariant(i.docType, i.totalCents) === "rfce") {
    return (
      `https://fc.dgii.gov.do/${env}/consultatimbrefc?rncemisor=${enc(i.issuerRnc)}` +
      `&encf=${encf}&montototal=${total}&codigoseguridad=${enc(i.securityCode)}`
    );
  }
  return (
    `https://ecf.dgii.gov.do/${env}/consultatimbre?rncemisor=${enc(i.issuerRnc)}` +
    `&rnccomprador=${enc(i.buyerRnc ?? "")}&encf=${encf}&fechaemision=${isoToDgii(i.issueDate)}` +
    `&montototal=${total}&fechafirma=${formatDgiiDateTime(i.signedAt).replace(" ", "%20")}` +
    `&codigoseguridad=${enc(i.securityCode)}`
  );
}
