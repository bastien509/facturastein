/**
 * Builds one sample type 31 and one type 32 invoice, signs them with a TEST certificate, verifies the
 * signature and validates both against the official DGII XSDs. Used by the "xsd check on save" hook.
 * Uses .secrets/ if present, otherwise an in-memory certificate. Exit code 1 on any failure.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateTestCertificate } from "../src/cert";
import { issueEcf } from "../src/issue";
import { sampleInvoice31, sampleInvoice32, sampleMeta } from "../src/samples";
import { loadOfficialXsds } from "../src/node/xsd-files";

const repo = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const keyPath = resolve(repo, ".secrets/test-key.pem");
const certPath = resolve(repo, ".secrets/test-cert.pem");
const signing = existsSync(keyPath)
  ? { privateKeyPem: readFileSync(keyPath, "utf8"), certificatePem: readFileSync(certPath, "utf8") }
  : generateTestCertificate(new Date());
const xsd = loadOfficialXsds(resolve(repo, "data/dgii/xsd"));

let failed = false;
for (const [inv, type] of [[sampleInvoice31, 31], [sampleInvoice32, 32]] as const) {
  try {
    const r = await issueEcf(inv, { meta: sampleMeta(type), signing, xsd });
    console.log(`[xsd-check] e-CF ${type} ${r.meta.encf}: XSD ${r.xsd.valid ? "OK" : "FALLA"}, firma ${r.verification.status}, total ${r.ticketText.match(/TOTAL RD\$\s+(\S+)/)?.[1]}, código ${r.securityCode}`);
  } catch (e) {
    failed = true;
    const err = e as { code?: string; userMessage?: string; details?: unknown; message: string };
    console.error(`[xsd-check] e-CF ${type} FALLA: ${err.code ?? ""} ${err.userMessage ?? err.message}`);
    if (err.details) console.error(JSON.stringify(err.details, null, 2).slice(0, 2000));
  }
}
console.log(`[xsd-check] ${new Date().toISOString()} ${failed ? "FALLÓ" : "todo bien"}`);
process.exit(failed ? 1 : 0);
