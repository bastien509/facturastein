#!/usr/bin/env node
/**
 * Honesty / compliance check (T2.11, HCK-2, HCK-9, HCK-11). Run with `npm run check`.
 * Fails (exit 1) when the repo:
 *   - ignores .kiro (hackathon requirement: /.kiro must be committed),
 *   - claims DGII approval or production submission (we only sign with a TEST certificate),
 *   - frames the product around Haiti (product rule in .kiro/steering/product.md),
 *   - contains something that looks like a secret (private key, API key).
 * Scans tracked + untracked files that git would commit (respects .gitignore).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });

const problems = [];

// 1. .kiro must never be ignored.
for (const p of [".kiro", ".kiro/steering/product.md", ".kiro/specs/facturastein/tasks.md", ".kiro/hooks/x.json", ".kiro/settings/mcp.json"]) {
  try {
    git("check-ignore", "-q", p);
    problems.push(`.gitignore ignores ${p} (must be committed)`);
  } catch {
    /* exit 1 = not ignored: good */
  }
}

// 2-4. Content rules over every file git would commit.
const files = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean);
// The spec and steering files state the rules themselves ("never claim ...", "nothing about Haiti"), so they are skipped.
const SKIP = /(^|\/)(package-lock\.json|data\/dgii\/xsd\/.*|docs\/research\.md|docs\/kiro-journal\.md|docs\/kiro-questions\.md|scripts\/check-honesty\.mjs)$|^\.kiro\/(specs|steering)\/|\.(png|jpe?g|gif|webp|ico|bin|woff2?|mp4|mp3|zip|pdf)$/i;
// A claim that is negated right before it ("not approved by DGII", "no enviado a la DGII") is the honesty statement, not a claim.
const NEGATED = /\b(no|not|nunca|never|is not|isn't|ni)\s+(\w+\s+){0,2}$/i;
const RULES = [
  // Claims we must never make. research.md and the journal quote DGII and discuss the rule itself, so they are skipped.
  { re: /aprobad[oa]s?\s+por\s+la\s+DGII|approved\s+by\s+(the\s+)?DGII|DGII[- ]approved|enviad[oa]s?\s+a\s+la\s+DGII/i, what: "claims DGII approval/submission", negatable: true },
  { re: /\bHait[ií]\b|\bhaitian|krey[oò]l/i, what: "Haiti framing (product rule)" },
  { re: /-----BEGIN (RSA |EC )?PRIVATE KEY-----/, what: "private key" },
  { re: /\bsk-(ant-)?[A-Za-z0-9_-]{20,}/, what: "API key" },
];
for (const f of files) {
  if (SKIP.test(f)) continue;
  let text;
  try {
    text = readFileSync(resolve(repo, f), "utf8");
  } catch {
    continue;
  }
  for (const { re, what, negatable } of RULES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))) {
      if (negatable && NEGATED.test(text.slice(Math.max(0, m.index - 24), m.index))) continue;
      problems.push(`${f}: ${what} -> "${m[0].slice(0, 60)}"`);
      break;
    }
  }
}

if (problems.length > 0) {
  console.error(`[check-honesty] ${problems.length} problem(s):\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`[check-honesty] OK: ${files.length} files scanned; .kiro committed; no DGII-approval claim, no Haiti framing, no secrets.`);
