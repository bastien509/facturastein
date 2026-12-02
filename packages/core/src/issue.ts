import { buildEcfXml, parseEcf, type EcfMeta } from "./ecf";
import { EngineError } from "./errors";
import { parseInvoice, type Invoice } from "./invoice";
import { invoiceIssues } from "./rules";
import { buildQrUrl, qrVariant, securityCode, type QrEnv, type QrVariant } from "./security";
import { signEcf, verifyEcf, type SigningMaterial, type VerifyResult } from "./sign";
import { buildTicketRows, renderEscPos, renderTicketHtml, renderTicketText, type Row } from "./ticket";
import { computeTotals, type Totals } from "./totals";
import { validateEcf, type XsdResult, type XsdSchemas } from "./xsd";

export interface IssueContext {
  meta: EcfMeta;
  signing: SigningMaterial;
  xsd: XsdSchemas;
  qrEnv?: QrEnv;
  paper?: 58 | 80;
  /** Certificate policy; default true (TEST certificate required). See CertificatePolicy in sign.ts. */
  testMode?: boolean;
}

export interface IssuedEcf {
  invoice: Invoice;
  meta: EcfMeta;
  totals: Totals;
  /** Signed e-CF XML. */
  xml: string;
  xsd: XsdResult;
  verification: VerifyResult;
  securityCode: string;
  qrUrl: string;
  qrVariant: QrVariant;
  ticketRows: Row[];
  ticketText: string;
  ticketHtml: string;
  escpos: Uint8Array;
}

/**
 * The whole deterministic pipeline: invoice -> rules -> XML -> sign -> verify -> XSD -> code + QR -> ticket.
 * Throws EngineError (Spanish userMessage) if anything fails; a failed document never yields a ticket.
 */
export async function issueEcf(input: unknown, ctx: IssueContext): Promise<IssuedEcf> {
  const parsed = parseInvoice(input);
  if (!parsed.ok) throw new EngineError("FACTURA_INVALIDA", parsed.issues.join(" "), parsed.issues);
  const invoice = parsed.value;
  const issues = invoiceIssues(invoice);
  if (issues.length > 0) throw new EngineError("FACTURA_INVALIDA", issues.map((i) => i.message).join(" "), issues);

  const unsigned = buildEcfXml(invoice, ctx.meta);
  const xml = signEcf(unsigned, ctx.signing, { testMode: ctx.testMode ?? true });

  // XSD first, so a schema problem is reported with libxml2's messages.
  const xsd = await validateEcf(xml, invoice.docType, ctx.xsd);
  if (!xsd.valid) throw new EngineError("XSD_INVALIDO", "El XML no cumple el esquema oficial de la DGII.", xsd.errors);
  // Full verification (well-formed + structure + pinned certificate + RSA + XSD) of what we just signed.
  const verification = await verifyEcf(xml, { xsd: ctx.xsd, pinnedCertificatePem: ctx.signing.certificatePem, testMode: ctx.testMode ?? true });
  if (verification.status !== "valid" || verification.signatureValue === undefined) {
    throw new EngineError("FIRMA_INVALIDA", "La firma recién creada no verifica.", verification);
  }

  const totals = computeTotals(invoice);
  const code = securityCode(verification.signatureValue);
  const qrUrl = buildQrUrl({
    env: ctx.qrEnv,
    docType: invoice.docType,
    issuerRnc: invoice.issuer.rnc,
    buyerRnc: invoice.buyer?.rnc,
    encf: ctx.meta.encf,
    issueDate: invoice.issueDate,
    totalCents: totals.montoTotal,
    signedAt: ctx.meta.signedAt,
    securityCode: code,
  });
  const rows = buildTicketRows({ invoice, meta: ctx.meta, securityCode: code, qrUrl, totals });
  const paper = ctx.paper ?? 58;
  const cols = paper === 58 ? 32 : 48;

  // The signed XML must read back to the same invoice we were asked to issue.
  const back = parseEcf(xml);
  if (JSON.stringify(sortKeys(back.invoice)) !== JSON.stringify(sortKeys(invoice))) {
    throw new EngineError("IDA_Y_VUELTA_FALLO", "El XML generado no coincide con la factura de origen.");
  }

  return {
    invoice,
    meta: ctx.meta,
    totals,
    xml,
    xsd,
    verification,
    securityCode: code,
    qrUrl,
    qrVariant: qrVariant(invoice.docType, totals.montoTotal),
    ticketRows: rows,
    ticketText: renderTicketText(rows, cols),
    ticketHtml: renderTicketHtml(rows, cols),
    escpos: renderEscPos(rows, { paper }),
  };
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, sortKeys(x)]),
    );
  }
  return v;
}
