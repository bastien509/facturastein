#!/usr/bin/env node
// facturastein CLI (CLI-1..6). Same libraries as the web app; works offline with the mock extractor.
// Run from the repo root: npx tsx packages/cli/src/main.ts <command> ...   (or: npm run cli -- <command> ...)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SYNTHETIC_ISSUER_RNC, contador, auditor, drIsoDate, generateTestCertificate, parseEcf, runPipeline, toHex, verifyEcf, type SigningMaterial,
} from "@facturastein/core";
import { loadOfficialXsds } from "@facturastein/core/node/xsd-files";
import { extractorFromEnv } from "@facturastein/ai";
import { loadDefaultRegistry } from "@facturastein/mcp-rnc";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SECRETS = resolve(repo, ".secrets");

const HELP = `facturastein: nota de voz o mensaje -> e-CF firmado (PRUEBA) -> ticket térmico
facturastein: voice note or message -> signed e-CF (TEST) -> thermal ticket

Uso / Usage:
  facturastein from-text "<mensaje>" [--out dir]   Extrae, firma, valida y escribe XML, ticket y .bin
                                                   Extract, sign, validate; write XML, ticket and .bin
  facturastein verify <archivo.xml> [--cert cert.pem]
                                                   Verifica firma + XSD oficial (sale 0/1) / verify (exit 0/1)
                                                   Fija el certificado: --cert, o el de .secrets/ si existe
                                                   Pins the certificate: --cert, or the one in .secrets/
  facturastein print <ticket.bin> --device <host:puerto|ruta> | --dry-run
                                                   Envía ESC/POS a la impresora o muestra hex / send or show hex
  facturastein rnc <rnc|cédula>                   Busca en el registro público de la DGII / registry lookup
  facturastein crew-review <archivo.xml>          Contador + Auditor DGII; sale 1 si bloquea / exit 1 on block

Sin ANTHROPIC_API_KEY se usa el extractor simulado (mock). Without ANTHROPIC_API_KEY the mock extractor is used.
Nada se envía a la DGII: certificado de PRUEBA. Nothing is sent to DGII: TEST certificate only.`;

function arg(name: string, args: string[]): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function signing(): SigningMaterial {
  const key = resolve(SECRETS, "test-key.pem");
  const cert = resolve(SECRETS, "test-cert.pem");
  if (existsSync(key) && existsSync(cert)) return { privateKeyPem: readFileSync(key, "utf8"), certificatePem: readFileSync(cert, "utf8") };
  const c = generateTestCertificate(new Date());
  mkdirSync(SECRETS, { recursive: true });
  writeFileSync(key, c.privateKeyPem);
  writeFileSync(cert, c.certificatePem);
  console.error(`[facturastein] certificado de PRUEBA nuevo en .secrets/ (no se sube al repo)`);
  return c;
}

/** Certificate to pin when verifying: --cert, else this machine's TEST certificate, else none (with a warning). */
function pinnedCertificate(args: string[]): string | undefined {
  const explicit = arg("--cert", args);
  const file = explicit ?? resolve(SECRETS, "test-cert.pem");
  if (existsSync(file)) return readFileSync(file, "utf8");
  if (explicit !== undefined) {
    console.error(`[facturastein] no existe el certificado / certificate not found: ${explicit}`);
    process.exit(64);
  }
  console.error("[facturastein] sin certificado fijado: la firma no prueba quién firmó / no pinned certificate: the signature does not prove who signed");
  return undefined;
}

function nextSequence(docType: 31 | 32): number {
  const file = resolve(SECRETS, "sequence.json");
  const seq = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>) : {};
  seq[docType] = (seq[docType] ?? 0) + 1;
  mkdirSync(SECRETS, { recursive: true });
  writeFileSync(file, JSON.stringify(seq));
  return seq[docType]!;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...args] = argv;
  if (cmd === undefined || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP);
    return 0;
  }
  const xsd = () => loadOfficialXsds(resolve(repo, "data/dgii/xsd"));

  if (cmd === "from-text") {
    const message = args.find((a) => !a.startsWith("--") && a !== arg("--out", args));
    if (!message) return usage("Falta el mensaje / message missing");
    const out = resolve(arg("--out", args) ?? "out");
    const registry = loadDefaultRegistry();
    const extractor = extractorFromEnv();
    const r = await runPipeline(message, {
      extract: (m) => extractor.extract(m),
      extractorName: extractor.name,
      settings: {
        issuer: { rnc: SYNTHETIC_ISSUER_RNC, razonSocial: "Colmado Doña Carmen (ejemplo)", direccion: "Calle del Sol 10, Santiago de los Caballeros" },
        issueDate: drIsoDate(new Date()), // Dominican calendar date, not UTC
        defaultPricesIncludeItbis: false,
      },
      signing: signing(),
      xsd: xsd(),
      now: new Date(),
      nextSequence,
      lookupRnc: (id) => registry.lookup(id),
      ownerName: "Doña Carmen",
    });
    for (const c of r.crew) console.log(`  [${c.status.toUpperCase().padEnd(5)}] ${c.role}: ${c.findings.map((f) => f.messageEs).join(" | ")}`);
    console.log(`\n${r.reply}\n`);
    if (r.status !== "issued") return r.status === "blocked" ? 1 : 2;
    mkdirSync(out, { recursive: true });
    const base = resolve(out, r.issued.meta.encf);
    writeFileSync(`${base}.xml`, r.issued.xml);
    writeFileSync(`${base}.txt`, r.issued.ticketText);
    writeFileSync(`${base}.bin`, r.issued.escpos);
    console.log(r.issued.ticketText);
    console.log(`\nEscrito / written: ${base}.xml, .txt, .bin`);
    return 0;
  }

  if (cmd === "verify") {
    const file = args[0];
    if (!file) return usage("Falta el XML / XML missing");
    const v = await verifyEcf(readFileSync(file, "utf8"), { xsd: xsd(), pinnedCertificatePem: pinnedCertificate(args) });
    console.log(v.status === "valid" ? "VÁLIDO / VALID (firma + XSD oficial)" : `INVÁLIDO / INVALID: ${v.status}${v.reason ? ` (${v.reason})` : ""}`);
    return v.status === "valid" ? 0 : 1;
  }

  if (cmd === "print") {
    const file = args[0];
    if (!file) return usage("Falta el .bin / .bin missing");
    const bytes = new Uint8Array(readFileSync(file));
    if (args.includes("--dry-run")) {
      console.log(toHex(bytes));
      return 0;
    }
    const device = arg("--device", args);
    if (!device) return usage("Falta --device o --dry-run / --device or --dry-run required");
    const hostPort = /^([\w.-]+):(\d+)$/.exec(device);
    if (hostPort) {
      // Network printers (port 9100) accept raw ESC/POS.
      await new Promise<void>((ok, fail) => {
        const s = connect(Number(hostPort[2]), hostPort[1]!, () => s.end(Buffer.from(bytes), () => ok()));
        s.on("error", fail);
      });
    } else writeFileSync(device, bytes); // e.g. a USB printer exposed as a device path
    console.log(`Enviado / sent ${bytes.byteLength} bytes a ${device}`);
    return 0;
  }

  if (cmd === "rnc") {
    const id = args[0];
    if (!id) return usage("Falta el RNC / ID missing");
    console.log(JSON.stringify(loadDefaultRegistry().lookup(id), null, 2));
    return 0;
  }

  if (cmd === "crew-review") {
    const file = args[0];
    if (!file) return usage("Falta el XML / XML missing");
    const xml = readFileSync(file, "utf8");
    const { invoice } = parseEcf(xml);
    const registry = loadDefaultRegistry();
    const reports = [contador(invoice, xml), await auditor(invoice, xml, { xsd: xsd(), pinnedCertificatePem: pinnedCertificate(args), lookupRnc: (id) => registry.lookup(id) })];
    console.log(JSON.stringify(reports, null, 2));
    return reports.some((r) => r.status === "block") ? 1 : 0;
  }

  return usage(`Comando desconocido / unknown command: ${cmd}`);
}

function usage(msg: string): number {
  console.error(`${msg}\n\n${HELP}`);
  return 64;
}

process.exitCode = await main(process.argv.slice(2));
