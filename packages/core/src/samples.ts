import { makeCedula, makeRnc } from "./ids";
import type { EcfMeta } from "./ecf";
import { testEncf } from "./ecf";
import type { DocType, Invoice } from "./invoice";

/**
 * SYNTHETIC data only (tech.md: no real taxpayer data). The IDs have valid check digits but belong to
 * nobody on purpose; they were checked against the local DGII dataset to make sure they are not in it.
 */
export const SYNTHETIC_ISSUER_RNC = makeRnc("99900001");
export const SYNTHETIC_BUYER_RNC = makeRnc("99900002");
export const SYNTHETIC_CEDULA = makeCedula("9990000003");

export const SAMPLE_SIGNED_AT = new Date("2026-12-01T22:30:00Z"); // 18:30 in Santo Domingo

const issuer = {
  rnc: SYNTHETIC_ISSUER_RNC,
  razonSocial: "Colmado Doña Carmen (ejemplo)",
  direccion: "Calle del Sol 10, Santiago de los Caballeros",
} as const;

/** "Le vendí dos cajas de Presidente y un saco de arroz a Ferretería Juan, pagó en efectivo." */
export const sampleInvoice31: Invoice = {
  docType: 31,
  issueDate: "2026-12-01",
  issuer: { ...issuer },
  buyer: { rnc: SYNTHETIC_BUYER_RNC, razonSocial: "Ferretería Juan (ejemplo)" },
  payment: "EFECTIVO",
  pricesIncludeItbis: false,
  lines: [
    { name: "Cerveza Presidente, caja", quantity: "2", unitPrice: "1200", rate: "ITBIS18", kind: "BIEN" },
    { name: "Arroz, saco", quantity: "1", unitPrice: "1850.50", rate: "EXENTO", kind: "BIEN" },
  ],
  currency: "DOP",
};

/** Final consumer: no buyer data, prices include ITBIS, small total (short QR). */
export const sampleInvoice32: Invoice = {
  docType: 32,
  issueDate: "2026-12-01",
  issuer: { ...issuer },
  payment: "EFECTIVO",
  pricesIncludeItbis: true,
  lines: [
    { name: "Aceite de cocina, litro", quantity: "2", unitPrice: "236", rate: "ITBIS18", kind: "BIEN" },
    { name: "Recarga celular", quantity: "1", unitPrice: "100", rate: "ITBIS0", kind: "SERVICIO" },
  ],
  currency: "DOP",
};

export function sampleMeta(docType: DocType, sequence = 1): EcfMeta {
  return {
    encf: testEncf(docType, sequence),
    ...(docType === 31 ? { fechaVencimientoSecuencia: "2026-12-31" } : {}),
    signedAt: SAMPLE_SIGNED_AT,
  };
}
