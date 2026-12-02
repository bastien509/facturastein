#!/usr/bin/env node
/**
 * Small wrapper used by the Kiro hooks in .kiro/hooks/. It runs one npm script and appends a
 * timestamped record to logs/hooks.log (gitignored), so we can prove whether a hook really fired.
 * Usage: node scripts/hook-run.mjs <hook-name> <npm-script>
 * The hook's stdin (JSON event from Kiro) is saved in the record too, truncated.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Extra KEY=VALUE arguments become environment variables (portable; no shell syntax needed on Windows).
const args = process.argv.slice(2);
const envArgs = Object.fromEntries(args.filter((a) => /^[A-Z_][A-Z0-9_]*=/.test(a)).map((a) => [a.split("=")[0], a.slice(a.indexOf("=") + 1)]));
const [hookName = "unknown", npmScript = "test"] = args.filter((a) => !/^[A-Z_][A-Z0-9_]*=/.test(a));
let event = "";
try {
  if (!process.stdin.isTTY) event = readFileSync(0, "utf8").slice(0, 600);
} catch {
  /* no stdin */
}

const started = new Date();
const r = spawnSync("npm", ["run", "--silent", npmScript], { cwd: repo, encoding: "utf8", shell: true, timeout: 280_000, env: { ...process.env, ...envArgs } });
const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n");
const summary = out.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).filter((l) => /Test Files|Tests |\[xsd-check\]|FAIL|Error/.test(l)).slice(-12);

mkdirSync(resolve(repo, "logs"), { recursive: true });
// Full output of the latest run of this hook (ANSI colors stripped), for per-file test counts.
writeFileSync(
  resolve(repo, `logs/${hookName}.last.txt`),
  `start ${started.toISOString()} end ${new Date().toISOString()} exit ${r.status} env ${JSON.stringify(envArgs)}\n${out.join("\n").replace(/\x1b\[[0-9;]*m/g, "")}\n`,
);
appendFileSync(
  resolve(repo, "logs/hooks.log"),
  [
    `=== ${hookName} | start ${started.toISOString()} | end ${new Date().toISOString()} | exit ${r.status} | env ${JSON.stringify(envArgs)}`,
    `event: ${event.replace(/\s+/g, " ")}`,
    ...summary,
    "",
  ].join("\n"),
);
process.stdout.write(`${hookName}: exit ${r.status}\n${summary.join("\n")}\n`);
process.exit(r.status === 0 ? 0 : 1);
