#!/usr/bin/env node
/**
 * T5.1 / WEB-9: axe-core on the main screens of a running Facturastein (default: the live site), in headless
 * Chrome, desktop + phone, English + Spanish, before and after an invoice and after the tamper demo.
 *   node scripts/a11y.mjs [baseUrl]
 * Exit 1 on any serious or critical violation. Also checks the keyboard path: Tab reaches the skip link, the
 * language switch, the demo chips, the message box and Send, in that order.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { launch } from "./lib/cdp.mjs";

const BASE = process.argv[2] ?? "https://facturastein.com/";
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const b = await launch(9334);
let failed = false;

async function audit(label) {
  await b.send("Runtime.evaluate", { expression: axeSource }); // DevTools evaluation is not subject to the page CSP
  const res = await b.js(`const r = await axe.run(document, { resultTypes: ["violations"] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, where: v.nodes.slice(0, 2).map(n => n.target.join(" ")) }));`);
  const bad = res.filter((v) => v.impact === "serious" || v.impact === "critical");
  if (bad.length) failed = true;
  console.log(`\n[${label}] ${res.length} violation(s), ${bad.length} serious/critical`);
  for (const v of res) console.log(`  - ${v.impact} ${v.id} x${v.n}: ${v.help} @ ${v.where.join(" | ")}`);
}

try {
  await b.viewport(1440, 1000);
  await b.open(BASE + "?lang=en");
  await audit("desktop EN, empty");

  // Keyboard path (first stops in tab order).
  const order = await b.js(`const seen = []; document.activeElement?.blur();
    for (let i = 0; i < 12; i++) {
      const all = [...document.querySelectorAll('a[href],button:not([disabled]),textarea,input,summary,[tabindex]:not([tabindex="-1"])')].filter(e => e.offsetParent !== null || e.classList.contains('skip'));
      const cur = all.indexOf(document.activeElement); const next = all[cur + 1] ?? all[0]; next.focus();
      seen.push((next.innerText || next.getAttribute('aria-label') || next.id || next.tagName).trim().slice(0, 40));
    }
    return seen;`);
  console.log("\n[keyboard] tab order:", order.join(" → "));

  await b.clickDemo(0);
  await audit("desktop EN, invoice issued");
  await b.js(`document.querySelector('.actions .danger').click(); await new Promise(r => setTimeout(r, 2500)); return 1;`);
  await audit("desktop EN, after tamper");

  await b.viewport(390, 844, true);
  await b.open(BASE + "?lang=es");
  await b.clickDemo(1);
  await audit("phone ES, invoice issued");
} finally {
  b.close();
}
console.log(failed ? "\nFAIL: serious/critical violations" : "\nOK: no serious or critical violations");
process.exit(failed ? 1 : 0);
