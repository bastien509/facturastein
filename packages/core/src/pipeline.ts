// The whole crew pipeline (design.md section 1): message -> Extractor -> draft -> engine (build, sign,
// verify, XSD) -> Contador -> Auditor DGII -> Escritor. Pure orchestration: the extractor and the RNC
// lookup are injected (AI and dataset live outside core), the clock comes in as `now`.
import {
  auditor, contador, crewOk, escritorBlocked, escritorBlockedEn, escritorIssued, escritorIssuedEn, escritorQuestions, escritorQuestionsEn,
  type CrewReport, type RncLookupFn,
} from "./crew";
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

/** `reply` is the Spanish message for the owner; `replyEn` is its English twin for the web demo. */
export type PipelineResult =
  | { status: "issued"; crew: CrewReport[]; reply: string; replyEn: string; issued: IssuedEcf }
  | { status: "needs_info"; crew: CrewReport[]; reply: string; replyEn: string; questions: string[]; questionsEn: string[] }
  | { status: "blocked"; crew: CrewReport[]; reply: string; replyEn: string };

export async function runPipeline(message: string, deps: PipelineDeps): Promise<PipelineResult> {
  const crew: CrewReport[] = [];
  const raw = await deps.extract(message);
  const extracted = parseExtraction(raw);
  if (!extracted.ok) {
    const why = extracted.reasons.slice(0, 2).join("; ");
    crew.push({ role: "Extractor", status: "block", findings: [{ code: "EXTRACTOR_RECHAZADO", messageEs: `Respuesta rechazada (${deps.extractorName}): ${why}`, messageEn: `Output rejected (${deps.extractorName}): ${why}` }] });
    return {
      status: "needs_info",
      crew,
      reply: escritorQuestions([extracted.questionEs]),
      replyEn: escritorQuestionsEn([extracted.questionEn]),
      questions: [extracted.questionEs],
      questionsEn: [extracted.questionEn],
    };
  }
  const conv = draftToInvoice(extracted.draft, deps.settings);
  if (!conv.ok) {
    const questions = conv.missing.map((m) => m.questionEs);
    const questionsEn = conv.missing.map((m) => m.questionEn ?? m.questionEs);
    const n = extracted.draft.items.length;
    crew.push({ role: "Extractor", status: "warn", findings: [{ code: "EXTRACTOR_FALTAN_DATOS", messageEs: `Entendí ${n} artículo(s), pero faltan datos (${deps.extractorName}).`, messageEn: `Understood ${n} item(s), but some details are missing (${deps.extractorName}).` }] });
    return { status: "needs_info", crew, reply: escritorQuestions(questions), replyEn: escritorQuestionsEn(questionsEn), questions, questionsEn };
  }
  const invoice = conv.invoice;
  crew.push(
    crewOk("Extractor", {
      code: "EXTRACTOR_OK",
      messageEs: `${invoice.lines.length} artículo(s), ${invoice.docType === 31 ? "crédito fiscal (31)" : "consumo (32)"}, extraído con ${deps.extractorName}.`,
      messageEn: `${invoice.lines.length} item(s), ${invoice.docType === 31 ? "tax-credit invoice (31)" : "consumer invoice (32)"}, extracted by ${deps.extractorName}.`,
    }),
  );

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
    return { status: "blocked", crew, reply: escritorBlocked(crew.at(-1)!.findings), replyEn: escritorBlockedEn(crew.at(-1)!.findings) };
  }

  crew.push(contador(invoice, issued.xml));
  crew.push(await auditor(invoice, issued.xml, { xsd: deps.xsd, pinnedCertificatePem: deps.signing.certificatePem, lookupRnc: deps.lookupRnc }));
  const blocking = crew.filter((c) => c.status === "block");
  if (blocking.length > 0) {
    const f = blocking.flatMap((b) => b.findings);
    return { status: "blocked", crew, reply: escritorBlocked(f), replyEn: escritorBlockedEn(f) };
  }

  const replyInput = {
    ownerName: deps.ownerName,
    docType: invoice.docType,
    encf: meta.encf,
    totalCents: issued.totals.montoTotal,
    buyerName: invoice.buyer?.razonSocial,
    securityCode: issued.securityCode,
  };
  const reply = escritorIssued(replyInput);
  const replyEn = escritorIssuedEn(replyInput);
  crew.push(crewOk("Escritor", { code: "ESCRITOR_OK", messageEs: "Respuesta en español lista (plantilla, sin IA).", messageEn: "Reply written from a template (no AI), in Spanish and English." }));
  return { status: "issued", crew, reply, replyEn, issued };
}
