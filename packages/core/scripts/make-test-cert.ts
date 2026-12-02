/**
 * scripts/make-test-cert: generates a TEST RSA-2048 key + self-signed certificate into <repo>/.secrets/
 * (gitignored, never committed). Usage: npm run cert:test [-- --force]
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { certificateSubject, generateTestCertificate } from "../src/cert";

const repo = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const dir = resolve(repo, ".secrets");
const keyPath = resolve(dir, "test-key.pem");
const certPath = resolve(dir, "test-cert.pem");

if (existsSync(keyPath) && !process.argv.includes("--force")) {
  console.log(`Ya existe ${keyPath}. Usa --force para generar otro.`);
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
const c = generateTestCertificate(new Date());
writeFileSync(keyPath, c.privateKeyPem, { mode: 0o600 });
writeFileSync(certPath, c.certificatePem);
console.log(`Certificado de PRUEBA creado en .secrets/ (no se sube a git).`);
console.log(`Sujeto: ${certificateSubject(c.certificatePem)}`);
