import forge from "node-forge";

export interface TestCertificate {
  privateKeyPem: string;
  certificatePem: string;
}

export const TEST_CERT_SUBJECT = "FACTURASTEIN TEST - NOT FOR DGII";

/**
 * Generates a TEST RSA-2048 key and a self-signed certificate (SHA-256).
 * The subject always contains "TEST"; sign() refuses any certificate whose subject does not (ENG-16).
 * Never commit the output: scripts/make-test-cert.ts writes it to .secrets/ (gitignored).
 */
export function generateTestCertificate(now: Date): TestCertificate {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = forge.util.bytesToHex(forge.random.getBytesSync(8)).replace(/^[89a-f]/, "1");
  cert.validity.notBefore = new Date(now.getTime() - 24 * 3600 * 1000);
  cert.validity.notAfter = new Date(now.getTime() + 365 * 24 * 3600 * 1000);
  const attrs = [
    { name: "commonName", value: TEST_CERT_SUBJECT },
    { name: "organizationName", value: "FACTURASTEIN TEST ONLY" },
    { name: "countryName", value: "DO" },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return {
    privateKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certificatePem: forge.pki.certificateToPem(cert),
  };
}

export function certificateSubject(certificatePem: string): string {
  const cert = forge.pki.certificateFromPem(certificatePem);
  return cert.subject.attributes.map((a) => `${a.shortName ?? a.name}=${String(a.value)}`).join(", ");
}

export function isTestCertificate(certificatePem: string): boolean {
  const cert = forge.pki.certificateFromPem(certificatePem);
  return cert.subject.attributes.some((a) => String(a.value).toUpperCase().includes("TEST"));
}

/** PEM -> base64 DER body without header lines, as DGII's sample puts it in <X509Certificate>. */
export function pemBody(pem: string): string {
  return pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
}

export function pemFromBody(body: string): string {
  const lines = body.replace(/\s+/g, "").match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}
