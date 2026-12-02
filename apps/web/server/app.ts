// Facturastein web API (design.md section 7, WEB-11, WEB-12, EXT-5). Stateless: no database; invoices live
// in the browser (IndexedDB). The AI keys exist only here, in the server environment.
import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import {
  SYNTHETIC_ISSUER_RNC, contador, drIsoDate, formatCentsDisplay, generateTestCertificate, mockExtract, parseEcf, runPipeline,
  tamperMontoTotal, verifyEcf, type PipelineResult, type SigningMaterial, type XsdSchemas,
} from "@facturastein/core";
import { MAX_AUDIO_BYTES, type Extractor, type Transcriber } from "@facturastein/ai";
import type { RncRegistry } from "@facturastein/mcp-rnc/registry";
import { isDemoMessage } from "../src/demos";
import { createRateLimiter, type RateLimitOptions } from "./rate-limit";

export const MAX_MESSAGE_CHARS = 4000; // design.md: 4 KB text cap
const MAX_XML_CHARS = 200_000;
// Body byte caps, enforced while reading. JSON escaping can turn one character into at most 6 bytes
// ("\u0000"), so any body that passes the character caps above always fits.
export const MAX_ISSUE_BODY_BYTES = 32 * 1024;
export const MAX_VERIFY_BODY_BYTES = MAX_XML_CHARS * 6 + 1024;

export interface AppDeps {
  extractor: Extractor;
  transcriber?: Transcriber;
  registry: RncRegistry;
  xsd: XsdSchemas;
  signing: SigningMaterial;
  now?: () => Date;
  /** Requests per client per window for /api/issue and /api/transcribe (shared budget). */
  rateLimit?: RateLimitOptions;
  /** Requests per client per window for /api/verify (its own budget). */
  verifyRateLimit?: RateLimitOptions;
  /**
   * Behind the petiht.com PHP proxy: /api/* requires this header value. X-Forwarded-For is trusted only
   * when this secret is set or the TCP peer is loopback (nginx on the same host); otherwise the socket
   * address is the client key.
   */
  proxySecret?: string;
}

const LOOPBACK = /^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1|::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;

/** TCP peer address; undefined when the app runs in-process without a socket (tests). */
function peerAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

const TOO_LARGE = Symbol("too-large");

/** Reads the body but stops as soon as it passes `maxBytes`, so an oversize upload is never buffered whole. */
async function readCapped(req: Request, maxBytes: number): Promise<Uint8Array | typeof TOO_LARGE> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) return TOO_LARGE;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/** Same contract as `c.req.json().catch(() => null)`, with a byte cap. */
async function readJsonCapped(req: Request, maxBytes: number): Promise<unknown> {
  const raw = await readCapped(req, maxBytes);
  if (raw === TOO_LARGE) return TOO_LARGE;
  try {
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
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
  const aiLimiter = createRateLimiter(deps.rateLimit ?? { max: 30, windowMs: 5 * 60_000 });
  const verifyLimiter = createRateLimiter(deps.verifyRateLimit ?? { max: 60, windowMs: 5 * 60_000 });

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

  // Rate-limit key. A client-sent X-Forwarded-For is ignored unless the request came through our own
  // proxy; then the rightmost entry is used, because that is the one the proxy wrote.
  const clientKey = (c: Context) => {
    const peer = peerAddress(c);
    if (deps.proxySecret !== undefined || (peer !== undefined && LOOPBACK.test(peer))) {
      const forwarded = (c.req.header("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      if (forwarded.length > 0) return forwarded[forwarded.length - 1]!;
    }
    return peer ?? "local";
  };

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
    if (aiLimiter.hit(clientKey(c))) return c.json(TOO_MANY, 429);
    const tooLong = () => c.json(err(`El mensaje es muy largo (máximo ${MAX_MESSAGE_CHARS} caracteres).`, `The message is too long (max ${MAX_MESSAGE_CHARS} characters).`), 413);
    const parsed = await readJsonCapped(c.req.raw, MAX_ISSUE_BODY_BYTES);
    if (parsed === TOO_LARGE) return tooLong();
    const body = parsed as { message?: unknown } | null;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (message === "") return c.json(err("Escribe o graba la venta primero.", "Type or record the sale first."), 400);
    if (message.length > MAX_MESSAGE_CHARS) return tooLong();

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

  // WEB-6: "Verificar firma" and the "Alterar un byte" demo (tamper=true first adds 1 to the first digit of
  // MontoTotal, wrapping 9 to 0, e.g. 656.96 -> 756.96; see tamperMontoTotal in core).
  app.post("/api/verify", async (c) => {
    if (verifyLimiter.hit(clientKey(c))) return c.json(TOO_MANY, 429);
    const badXml = () => c.json(err("XML vacío o demasiado grande.", "XML is empty or too large."), 400);
    const parsed = await readJsonCapped(c.req.raw, MAX_VERIFY_BODY_BYTES);
    if (parsed === TOO_LARGE) return badXml();
    const body = parsed as { xml?: unknown; tamper?: unknown } | null;
    const original = typeof body?.xml === "string" ? body.xml : "";
    if (original === "" || original.length > MAX_XML_CHARS) return badXml();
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
    if (aiLimiter.hit(clientKey(c))) return c.json(TOO_MANY, 429);
    const type = c.req.header("content-type") ?? "";
    if (!/^audio\//.test(type)) return c.json(err("Formato de audio no soportado.", "Unsupported audio format."), 415);
    const buf = await readCapped(c.req.raw, MAX_AUDIO_BYTES);
    if (buf === TOO_LARGE) return c.json(err("La nota de voz es muy larga (máximo 1 MB).", "The voice note is too long (max 1 MB)."), 413);
    const r = await deps.transcriber.transcribe(buf, type);
    return "error" in r ? c.json(r, 502) : c.json(r);
  });

  return app;
}
