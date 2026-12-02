import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import {
  PAYMENTS,
  RATE_GROUPS,
  cleanText,
  generateTestCertificate,
  invoiceIssues,
  makeCedula,
  makeRnc,
  parseInvoice,
  testEncf,
  type DocType,
  type EcfMeta,
  type IssueContext,
  type Invoice,
  type SigningMaterial,
  type XsdSchemas,
} from "../src";
import { loadOfficialXsds } from "../src/node/xsd-files";

/**
 * Number of fast-check runs. `npm test` uses the full number written in each test. The on-save hook
 * sets FC_RUNS (for example 50) to cap every property so the hook gives feedback in seconds.
 */
export function runs(full: number): number {
  const cap = Number(process.env.FC_RUNS);
  return Number.isInteger(cap) && cap > 0 ? Math.min(full, cap) : full;
}

export const REPO_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
export const XSD_DIR = resolve(REPO_ROOT, "data/dgii/xsd");

export const xsds: XsdSchemas = loadOfficialXsds(XSD_DIR);

let cert: SigningMaterial | undefined;
/** One TEST certificate per test file (generation takes about 100 ms). Never written to disk here. */
export function testCert(): SigningMaterial {
  cert ??= generateTestCertificate(new Date("2026-12-01T00:00:00Z"));
  return cert;
}

export function ctxFor(meta: EcfMeta, extra: Partial<IssueContext> = {}): IssueContext {
  return { meta, signing: testCert(), xsd: xsds, ...extra };
}

// ---------------------------------------------------------------------------
// Generators. Synthetic data only. They cover: all ITBIS rates, exempt lines, many lines, large
// amounts, the RD$250,000 boundary, both document types, and awkward text (accents, XML specials,
// emoji, control characters).
// ---------------------------------------------------------------------------

const digit = fc.integer({ min: 0, max: 9 });
export const rncArb = fc.array(digit, { minLength: 8, maxLength: 8 }).map((d) => makeRnc(d.join("")));
export const cedulaArb = fc.array(digit, { minLength: 10, maxLength: 10 }).map((d) => makeCedula(d.join("")));

const TEXT_CHARS = [
  ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ..."áéíóúñÑüÁÉÍÓÚ¿¡ºª",
  " ", " ", " ", "  ",
  ..."&<>\"'",
  "-", ".", ",", "/", "%", "#", "(", ")",
  "🍺", "😀", "\u00a0", "\t",
];
const CONTROL_CHARS = ["\u0000", "\u0007", "\u001f", "\u007f", "\u0085", "\ufffe"];

/** Text that cleanText turns into something non-empty and at most `max` code points. */
export function textArb(max: number, withControls = true) {
  const pool = withControls ? [...TEXT_CHARS, ...CONTROL_CHARS] : TEXT_CHARS;
  return fc
    .array(fc.constantFrom(...pool), { minLength: 1, maxLength: max })
    .map((a) => a.join(""))
    .filter((s) => cleanText(s).length > 0);
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

export const isoDateArb = fc
  .tuple(fc.integer({ min: 1990 + 10, max: 2099 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }))
  .map(([y, m, d]) => `${y}-${pad(m, 2)}-${pad(d, 2)}`);

const decimalFrom = (intMax: number, fracDigits: number, intMin = 0) =>
  fc
    .tuple(fc.integer({ min: intMin, max: intMax }), fc.option(fc.integer({ min: 0, max: 10 ** fracDigits - 1 }), { nil: undefined }), fc.integer({ min: 0, max: fracDigits }))
    .map(([i, f, w]) => (f === undefined || w === 0 ? String(i) : `${i}.${pad(f, fracDigits).slice(0, w)}`));

const quantityArb = fc.oneof(
  { weight: 6, arbitrary: decimalFrom(200, 2, 1) },
  { weight: 1, arbitrary: decimalFrom(100000, 2, 1) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 99 }).map((f) => `0.${pad(f, 2)}`) },
);

const unitPriceArb = fc.oneof(
  { weight: 6, arbitrary: decimalFrom(5000, 4) },
  { weight: 2, arbitrary: decimalFrom(100_000_000, 4) }, // large amounts
  { weight: 1, arbitrary: fc.constant("0") },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 9999 }).map((f) => `0.${pad(f, 4)}`) }, // sub-peso, 4 decimals
);

export const lineArb = fc.record({
  name: textArb(80),
  quantity: quantityArb,
  unitPrice: unitPriceArb,
  rate: fc.constantFrom(...RATE_GROUPS),
  kind: fc.constantFrom<"BIEN" | "SERVICIO">("BIEN", "SERVICIO"),
});

const linesArb = fc.oneof(
  { weight: 8, arbitrary: fc.array(lineArb, { minLength: 1, maxLength: 12 }) },
  { weight: 1, arbitrary: fc.integer({ min: 100, max: 160 }).chain((n) => fc.array(lineArb, { minLength: n, maxLength: n })) }, // many lines (fast-check biases arrays small, so force the size)
);

/** Lines whose single total sits right around RD$250,000.00 (the RFCE / short-QR boundary). */
const boundaryLinesArb = fc.integer({ min: 24_999_990, max: 25_000_010 }).map((cents) => [
  { name: "Equipo (límite 250 mil)", quantity: "1", unitPrice: `${Math.floor(cents / 100)}.${pad(cents % 100, 2)}`, rate: "EXENTO" as const, kind: "BIEN" as const },
]);

const buyerFor = (docType: DocType, withId: boolean) =>
  fc.record({ rnc: docType === 31 || withId ? rncArb : fc.option(fc.oneof(rncArb, cedulaArb), { nil: undefined }), razonSocial: fc.option(textArb(150), { nil: undefined }) });

/** Any rule-valid invoice of the given type (or either). */
export function invoiceArb(docType?: DocType): fc.Arbitrary<Invoice> {
  const type: fc.Arbitrary<DocType> = docType === undefined ? fc.constantFrom<DocType>(31, 32) : fc.constant(docType);
  return type
    .chain((t) =>
      fc.record({
        docType: fc.constant(t),
        issueDate: isoDateArb,
        issuer: fc.record({ rnc: rncArb, razonSocial: textArb(150), direccion: textArb(100) }),
        buyer:
          t === 31
            ? fc.record({ rnc: rncArb, razonSocial: textArb(150) })
            : fc.oneof(fc.constant(undefined), buyerFor(32, false), fc.record({ razonSocial: textArb(150) })),
        payment: fc.constantFrom(...PAYMENTS),
        pricesIncludeItbis: fc.boolean(),
        lines: fc.oneof({ weight: 12, arbitrary: linesArb }, { weight: 1, arbitrary: boundaryLinesArb }),
        currency: fc.constant("DOP" as const),
        dueDate: isoDateArb,
      }),
    )
    .map((r) => {
      const inv: Record<string, unknown> = { ...r };
      if (r.payment !== "CREDITO") delete inv.dueDate;
      else inv.dueDate = r.dueDate < r.issueDate ? r.issueDate : r.dueDate;
      // Buyer with no fields would be dropped by the schema; keep the object tidy.
      if (r.buyer === undefined || ((!("rnc" in r.buyer) || r.buyer.rnc === undefined) && r.buyer.razonSocial === undefined)) delete inv.buyer;
      return inv;
    })
    .map((inv) => {
      const first = canonical(inv as unknown as Invoice);
      // Consumer invoices of RD$250,000 or more need a buyer ID (rule); add one when the generator left it out.
      if (invoiceIssues(first).some((i) => i.code === "CONSUMO_MAYOR_REQUIERE_ID")) {
        return canonical({ ...first, buyer: { ...first.buyer, rnc: makeRnc("99900002") } } as Invoice);
      }
      return first;
    })
    .filter((inv) => invoiceIssues(inv).length === 0);
}

/** Run the schema once so generated values are in canonical form (trimmed text, canonical decimals). */
export function canonical(inv: Invoice): Invoice {
  const r = parseInvoice(inv);
  if (!r.ok) throw new Error(`generator produced an invalid invoice: ${r.issues.join("; ")}`);
  return r.value;
}

export const metaArb = (docType: DocType): fc.Arbitrary<EcfMeta> =>
  fc
    .record({
      seq: fc.integer({ min: 1, max: 9_999_999_999 }),
      venc: isoDateArb,
      secs: fc.integer({ min: 1_577_836_800, max: 4_000_000_000 }), // 2020 .. 2096
    })
    .map((r) => ({
      encf: testEncf(docType, r.seq),
      ...(docType === 31 ? { fechaVencimientoSecuencia: r.venc } : {}),
      signedAt: new Date(r.secs * 1000),
    }));
