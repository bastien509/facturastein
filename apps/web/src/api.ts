// Typed client for the Facturastein API (server/app.ts). Relative URLs so the app works under any base path.
export type CrewStatus = "ok" | "warn" | "block";
export interface CrewReport {
  role: "Extractor" | "Contador" | "Auditor DGII" | "Escritor";
  status: CrewStatus;
  findings: { code: string; messageEs: string; messageEn?: string }[];
}
export interface IssuedInvoice {
  encf: string;
  docType: 31 | 32;
  issueDate: string;
  buyerName: string | null;
  buyerRnc: string | null;
  securityCode: string;
  qrUrl: string;
  xml: string;
  ticketHtml: string;
  ticketText: string;
  escposBase64: string;
  totals: {
    totalCents: string;
    itbisCents: string;
    exentoCents: string;
    gravadoCents: string;
    itbis18Cents: string;
    itbis16Cents: string;
    totalDisplay: string;
    itbisDisplay: string;
  };
}
export interface IssueResponse {
  status: "issued" | "needs_info" | "blocked";
  crew: CrewReport[];
  reply: string;
  replyEn: string;
  extractor: string;
  questions?: string[];
  questionsEn?: string[];
  invoice?: IssuedInvoice;
}
export interface Health {
  ok: boolean;
  extractor: string;
  transcriber: string | null;
  rncSource: string;
}
export interface VerifyResponse {
  status: "valid" | "invalid" | "malformed";
  reason?: string;
  contador: CrewReport | null;
  changed: { from?: string; to?: string } | null;
}

/** Carries both languages so the page can show the visitor's one. */
export class ApiError extends Error {
  constructor(
    readonly es: string,
    readonly en: string,
  ) {
    super(es);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; errorEn?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Error del servidor (${res.status}).`, data.errorEn ?? `Server error (${res.status}).`);
  return data;
}
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  health: () => call<Health>("api/health"),
  issue: (message: string) => call<IssueResponse>("api/issue", json({ message })),
  verify: (xml: string, tamper: boolean) => call<VerifyResponse>("api/verify", json({ xml, tamper })),
  transcribe: (audio: Blob) =>
    call<{ text: string }>("api/transcribe", { method: "POST", headers: { "content-type": audio.type || "audio/webm" }, body: audio }),
};
