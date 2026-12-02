// Facturastein web API (design.md section 7, WEB-11, WEB-12, EXT-5). Stateless: no database; invoices live
// in the browser (IndexedDB). The AI keys exist only here, in the server environment.
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import {
  SYNTHETIC_ISSUER_RNC, contador, drIsoDate, formatCentsDisplay, generateTestCertificate, mockExtract, parseEcf, runPipeline,
  tamperMontoTotal, verifyEcf, type PipelineResult, type SigningMaterial, type XsdSchemas,
} from "@facturastein/core";
import { MAX_AUDIO_BYTES, type Extractor, type Transcriber } from "@facturastein/ai";
import type { RncRegistry } from "@facturastein/mcp-rnc/registry";
import { isDemoMessage } from "../src/demos";

export const MAX_MESSAGE_CHARS = 4000; // design.md: 4 KB text cap
const MAX_XML_CHARS = 200_000;

export interface AppDeps {
  extractor: Extractor;
  transcriber?: Transcriber;
  registry: RncRegistry;
  xsd: XsdSchemas;
  signing: SigningMaterial;
  now?: () => Date;
  /** Requests per IP per window for the expensive endpoints. */
  rateLimit?: { max: number; windowMs: number };
  /** Behind the petiht.com PHP proxy: /api/* requires this header value, and only then is X-Forwarded-For trusted. */
  proxySecret?: string;
}

/** Every API error carries Spanish (`error`) and English (`errorEn`); the page shows the visitor's language. */
const err = (error: string, errorEn: string) => ({ error, errorEn });
const TOO_MANY = err("Demasiadas solicitudes. Espera unos minutos.", "Too many requests. Wait a few minutes.");

const sameSecret = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** TEST certificate kept in .secrets/ (gitignored); generated on first start. */
export function loadOrCreateSigning(dir: string): SigningMaterial {
  const key = resolve(dir, "test-key.pem");
  const cert = resolve(dir, "test-cert.pem");
  if (existsSync(key) && existsSync(cert)) return { privateKeyPem: readFileSync(key, "utf8"), certificatePem: readFileSync(cert, "utf8") };
  const c = generateTestCertificate(new Date());
  mkdirSync(dir, { recursive: true });
  writeFileSync(key, c.privateKeyPem);
  writeFileSync(cert, c.certificatePem);
  return c;
}

const ISSUER = { rnc: SYNTHETIC_ISSUER_RNC, razonSocial: "Colmado Doña Carmen (ejemplo)", direccion: "Calle del Sol 10, Santiago de los Caballeros" };

function toClient(r: PipelineResult, extractorName: string) {
  const base = { status: r.status, crew: r.crew, reply: r.reply, replyEn: r.replyEn, extractor: extractorName };
  if (r.status === "needs_info") return { ...base, questions: r.questions, questionsEn: r.questionsEn };
  if (r.status !== "issued") return base;
  const i = r.issued;
  return {
    ...base,
    invoice: {
      encf: i.meta.encf,
      docType: i.invoice.docType,
      issueDate: i.invoice.issueDate,
      buyerName: i.invoice.buyer?.razonSocial ?? null,
      buyerRnc: i.invoice.buyer?.rnc ?? null,
      securityCode: i.securityCode,
      qrUrl: i.qrUrl,
      xml: i.xml,
      ticketHtml: i.ticketHtml,
      ticketText: i.ticketText,
      escposBase64: Buffer.from(i.escpos).toString("base64"),
      // Cents as strings (bigint does not survive JSON); display strings for the UI.
      totals: {
        totalCents: i.totals.montoTotal.toString(),
        itbisCents: i.totals.totalItbis.toString(),
        exentoCents: i.totals.montoExento.toString(),
        gravadoCents: i.totals.montoGravadoTotal.toString(),
        itbis18Cents: i.totals.groups.ITBIS18.itbisCents.toString(),
        itbis16Cents: i.totals.groups.ITBIS16.itbisCents.toString(),
        totalDisplay: "RD$" + formatCentsDisplay(i.totals.montoTotal),
        itbisDisplay: "RD$" + formatCentsDisplay(i.totals.totalItbis),
      },
    },
  };
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());
  // TEST sequence numbers; seeded from the clock so a restart does not reuse a number.
  const seq = { 31: Math.floor((Date.now() - Date.UTC(2026, 11, 1)) / 1000), 32: Math.floor((Date.now() - Date.UTC(2026, 11, 1)) / 1000) };
  const limit = deps.rateLimit ?? { max: 30, windowMs: 5 * 60_000 };
  const hits = new Map<string, number[]>();

  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Frame-Options", "DENY");
    c.header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
  });

  if (deps.proxySecret) {
    const secret = deps.proxySecret;
    app.use("/api/*", async (c, next) => {
      if (!sameSecret(c.req.header("x-facturastein-proxy") ?? "", secret)) return c.json(err("Acceso no permitido.", "Access denied."), 403);
      await next();
    });
  }

  const limited = (ip: string) => {
    const t = Date.now();
    const recent = (hits.get(ip) ?? []).filter((x) => t - x < limit.windowMs);
    recent.push(t);
    hits.set(ip, recent);
    return recent.length > limit.max;
  };
  const ipOf = (h: (n: string) => string | undefined) => (h("x-forwarded-for") ?? "").split(",")[0]!.trim() || "local";

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      extractor: deps.extractor.name,
      transcriber: deps.transcriber ? deps.transcriber.name : null,
      rncSource: deps.registry.source,
      honesty: "PRUEBA - NO ENVIADO A DGII",
    }),
  );

  app.post("/api/issue", async (c) => {
    if (limited(ipOf((n) => c.req.header(n)))) return c.json(TOO_MANY, 429);
    const body = (await c.req.json().catch(() => null)) as { message?: unknown } | null;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (message === "") return c.json(err("Escribe o graba la venta primero.", "Type or record the sale first."), 400);
    if (message.length > MAX_MESSAGE_CHARS) return c.json(err(`El mensaje es muy largo (máximo ${MAX_MESSAGE_CHARS} caracteres).`, `The message is too long (max ${MAX_MESSAGE_CHARS} characters).`), 413);

    let extractorName = deps.extractor.name;
    const extract = async (m: string) => {
      const out = await deps.extractor.extract(m);
      if (typeof out === "object" && out !== null && "error" in out) {
        // Operator log only (never sent to the browser); any key-looking string is redacted.
        console.warn(`[facturastein] extractor ${deps.extractor.name} error: ${String((out as { error: unknown }).error).replace(/sk-[\w-]{8,}/g, "[redacted]").slice(0, 300)}`);
      }
      // WEB-12: AI unreachable -> the three canned demo messages still work with the mock, labelled.
      if (deps.extractor.name !== "mock" && typeof out === "object" && out !== null && "error" in out && isDemoMessage(m)) {
        extractorName = "mock (offline demo: AI unreachable)";
        return mockExtract(m);
      }
      return out;
    };
    const t = now();
    const result = await runPipeline(message, {
      extract,
      get extractorName() {
        return extractorName;
      },
      settings: { issuer: ISSUER, issueDate: drIsoDate(t), defaultPricesIncludeItbis: false },
      signing: deps.signing,
      xsd: deps.xsd,
      now: t,
      nextSequence: (d) => ++seq[d],
      lookupRnc: (id) => deps.registry.lookup(id),
      ownerName: "Doña Carmen",
    });
    return c.json(toClient(result, extractorName));
  });

  // WEB-6: "Verificar firma" and the "Alterar un byte" demo (tamper=true changes MontoTotal by one cent first).
  app.post("/api/verify", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { xml?: unknown; tamper?: unknown } | null;
    const original = typeof body?.xml === "string" ? body.xml : "";
    if (original === "" || original.length > MAX_XML_CHARS) return c.json(err("XML vacío o demasiado grande.", "XML is empty or too large."), 400);
    const xml = body?.tamper === true ? tamperMontoTotal(original) : original;
    const v = await verifyEcf(xml, { xsd: deps.xsd, pinnedCertificatePem: deps.signing.certificatePem });
    let contadorReport = null;
    try {
      contadorReport = contador(parseEcf(xml).invoice, xml);
    } catch {
      /* unreadable XML: the verification result already says so */
    }
    const changed = body?.tamper === true ? { from: /<MontoTotal>([^<]*)</.exec(original)?.[1], to: /<MontoTotal>([^<]*)</.exec(xml)?.[1] } : null;
    return c.json({ status: v.status, reason: "reason" in v ? v.reason : undefined, contador: contadorReport, changed });
  });

  app.post("/api/transcribe", async (c) => {
    if (!deps.transcriber) return c.json(err("La nota de voz no está disponible en este servidor. Escribe la venta.", "Voice notes are not enabled on this server. Type the sale instead."), 503);
    if (limited(ipOf((n) => c.req.header(n)))) return c.json(TOO_MANY, 429);
    const type = c.req.header("content-type") ?? "";
    if (!/^audio\//.test(type)) return c.json(err("Formato de audio no soportado.", "Unsupported audio format."), 415);
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (buf.byteLength > MAX_AUDIO_BYTES) return c.json(err("La nota de voz es muy larga (máximo 1 MB).", "The voice note is too long (max 1 MB)."), 413);
    const r = await deps.transcriber.transcribe(buf, type);
    return "error" in r ? c.json(r, 502) : c.json(r);
  });

  return app;
}
