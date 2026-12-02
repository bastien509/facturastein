// The whole crew pipeline (design.md section 1): message -> Extractor -> draft -> engine (build, sign,
// verify, XSD) -> Contador -> Auditor DGII -> Escritor. Pure orchestration: the extractor and the RNC
// lookup are injected (AI and dataset live outside core), the clock comes in as `now`.
import { auditor, contador, crewOk, escritorBlocked, escritorIssued, escritorQuestions, type CrewReport, type RncLookupFn } from "./crew";
import { drIsoDate } from "./dates";
import { testEncf, type EcfMeta } from "./ecf";
import { EngineError } from "./errors";
import { draftToInvoice, parseExtraction, type ShopSettings } from "./extraction";
import type { DocType } from "./invoice";
import { issueEcf, type IssuedEcf } from "./issue";
import type { SigningMaterial } from "./sign";
import type { XsdSchemas } from "./xsd";

export interface PipelineDeps {
  /** Returns the model's raw output (object or JSON string). Anything else is rejected, never repaired. */
  extract: (message: string) => Promise<unknown>;
  /** "mock" or the model id, shown in the crew panel (EXT-5: the UI says when the mock is used). */
  extractorName: string;
  settings: ShopSettings;
  signing: SigningMaterial;
  xsd: XsdSchemas;
  now: Date;
  /** TEST sequence numbers, one counter per type. */
  nextSequence: (docType: DocType) => number;
  lookupRnc?: RncLookupFn;
  ownerName?: string;
  paper?: 58 | 80;
}

export type PipelineResult =
  | { status: "issued"; crew: CrewReport[]; reply: string; issued: IssuedEcf }
  | { status: "needs_info"; crew: CrewReport[]; reply: string; questions: string[] }
  | { status: "blocked"; crew: CrewReport[]; reply: string };

export async function runPipeline(message: string, deps: PipelineDeps): Promise<PipelineResult> {
  const crew: CrewReport[] = [];
  const raw = await deps.extract(message);
  const extracted = parseExtraction(raw);
  if (!extracted.ok) {
    crew.push({ role: "Extractor", status: "block", findings: [{ code: "EXTRACTOR_RECHAZADO", messageEs: `Respuesta rechazada (${deps.extractorName}): ${extracted.reasons.slice(0, 2).join("; ")}` }] });
    return { status: "needs_info", crew, reply: escritorQuestions([extracted.questionEs]), questions: [extracted.questionEs] };
  }
  const conv = draftToInvoice(extracted.draft, deps.settings);
  if (!conv.ok) {
    const questions = conv.missing.map((m) => m.questionEs);
    crew.push({ role: "Extractor", status: "warn", findings: [{ code: "EXTRACTOR_FALTAN_DATOS", messageEs: `Entendí ${extracted.draft.items.length} artículo(s), pero faltan datos (${deps.extractorName}).` }] });
    return { status: "needs_info", crew, reply: escritorQuestions(questions), questions };
  }
  const invoice = conv.invoice;
  crew.push(crewOk("Extractor", { code: "EXTRACTOR_OK", messageEs: `${invoice.lines.length} artículo(s), ${invoice.docType === 31 ? "crédito fiscal (31)" : "consumo (32)"}, extraído con ${deps.extractorName}.` }));

  const meta: EcfMeta = {
    encf: testEncf(invoice.docType, deps.nextSequence(invoice.docType)),
    ...(invoice.docType === 31 ? { fechaVencimientoSecuencia: `${drIsoDate(deps.now).slice(0, 4)}-12-31` } : {}),
    signedAt: deps.now,
  };
  let issued: IssuedEcf;
  try {
    issued = await issueEcf(invoice, { meta, signing: deps.signing, xsd: deps.xsd, paper: deps.paper ?? 58 });
  } catch (e) {
    const msg = e instanceof EngineError ? e.userMessage : "Error inesperado al firmar.";
    crew.push({ role: "Auditor DGII", status: "block", findings: [{ code: e instanceof EngineError ? e.code : "MOTOR_ERROR", messageEs: msg }] });
    return { status: "blocked", crew, reply: escritorBlocked(crew.at(-1)!.findings) };
  }

  crew.push(contador(invoice, issued.xml));
  crew.push(await auditor(invoice, issued.xml, { xsd: deps.xsd, pinnedCertificatePem: deps.signing.certificatePem, lookupRnc: deps.lookupRnc }));
  const blocking = crew.filter((c) => c.status === "block");
  if (blocking.length > 0) return { status: "blocked", crew, reply: escritorBlocked(blocking.flatMap((b) => b.findings)) };

  const reply = escritorIssued({
    ownerName: deps.ownerName,
    docType: invoice.docType,
    encf: meta.encf,
    totalCents: issued.totals.montoTotal,
    buyerName: invoice.buyer?.razonSocial,
    securityCode: issued.securityCode,
  });
  crew.push(crewOk("Escritor", { code: "ESCRITOR_OK", messageEs: "Respuesta en español lista (plantilla, sin IA)." }));
  return { status: "issued", crew, reply, issued };
}
