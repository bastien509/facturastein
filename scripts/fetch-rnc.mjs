#!/usr/bin/env node
/**
 * T3.1: downloads DGII's public RNC registry (docs/research.md section 4) into data/rnc/ (gitignored).
 * Never run in CI: tests and demos use the synthetic data/fixtures/rnc-sample.txt.
 *   node scripts/fetch-rnc.mjs [--force]
 * Steps: download to .part then rename, SHA-256 + size into data/rnc/MANIFEST.json, extract TMP/DGII_RNC.TXT
 * (tar handles zip on Windows 10+ and macOS; on Linux install unzip or bsdtar). Idempotent unless --force.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const URL_ZIP = "https://dgii.gov.do/app/WebApps/Consultas/RNC/DGII_RNC.zip";
const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../data/rnc");
const zip = resolve(dir, "DGII_RNC.zip");
const manifestPath = resolve(dir, "MANIFEST.json");
const force = process.argv.includes("--force");
mkdirSync(dir, { recursive: true });

if (existsSync(zip) && !force) {
  console.log(`[fetch-rnc] ${zip} exists; use --force to download again.`);
} else {
  const res = await fetch(URL_ZIP, { headers: { "User-Agent": "facturastein-hackathon/0.3 (+https://github.com)" } });
  if (!res.ok) throw new Error(`DGII answered HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(`${zip}.part`, buf);
  renameSync(`${zip}.part`, zip);
}

const bytes = readFileSync(zip);
const sha256 = createHash("sha256").update(bytes).digest("hex");
// On Windows use the system bsdtar (handles zip); a GNU tar from Git Bash would read "C:" as a remote host.
const tar = process.platform === "win32" ? resolve(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
execFileSync(tar, ["-xf", zip, "-C", dir], { stdio: "inherit" });
const txt = resolve(dir, "TMP/DGII_RNC.TXT");
const lines = readFileSync(txt).toString("latin1").split(/\r?\n/).length;
writeFileSync(manifestPath, JSON.stringify({ url: URL_ZIP, downloadedAt: new Date().toISOString(), zipBytes: bytes.length, sha256, physicalLines: lines }, null, 2));
console.log(`[fetch-rnc] ok: ${bytes.length} bytes, sha256 ${sha256.slice(0, 16)}..., ${lines} lines -> ${txt}`);
