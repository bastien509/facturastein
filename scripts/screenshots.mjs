#!/usr/bin/env node
/**
 * README screenshots (T5.3) from a running Facturastein (default: the live site), through headless Chrome.
 *   node scripts/screenshots.mjs [baseUrl]
 * Writes docs/img/*.png. Synthetic data only (the canned demo messages, the 999xxxxx RNC).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./lib/cdp.mjs";

const BASE = process.argv[2] ?? "https://facturastein.com/";
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../docs/img");
mkdirSync(OUT, { recursive: true });

const b = await launch(9335);
async function shot(name, clip) {
  const { data } = await b.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale: 1 } });
  writeFileSync(join(OUT, name), Buffer.from(data, "base64"));
  console.log("wrote", name);
}

try {
  // 1. Desktop, English, after the tax-credit demo: chat, crew chips, strip, signed receipt.
  await b.viewport(1440, 1100);
  await b.open(BASE + "?lang=en");
  await b.js(`indexedDB.deleteDatabase('facturastein'); return 1;`);
  await b.open(BASE + "?lang=en");
  await b.clickDemo(0);
  await b.js(`window.scrollTo(0, 0); return 1;`);
  await shot("desktop-issued.png", { x: 0, y: 0, width: 1440, height: 1100 });

  // 2. Tamper one byte: the receipt cracks, the Contador blocks it.
  await b.js(`document.querySelector('.actions .danger').click(); await new Promise(r => setTimeout(r, 2500)); return 1;`);
  const bench = await b.rect(".bench");
  await shot("tamper.png", { x: bench.x - 8, y: bench.y - 8, width: bench.width + 16, height: Math.min(bench.height + 16, 1300) });

  // 3. The assembly line on its own.
  await shot("pipeline.png", await b.rect(".strip"));

  // 4. The dashboard after a consumer sale too.
  await b.clickDemo(1);
  await shot("dashboard.png", await b.rect(".dash"));

  // 5. Missing price: the bot asks instead of inventing.
  await b.clickDemo(2, 8000);
  await shot("asks.png", await b.rect(".chat"));

  // 6. Phone, Spanish (what Doña Carmen sees).
  await b.viewport(390, 844, true);
  await b.open(BASE + "?lang=es");
  await b.clickDemo(0);
  await b.js(`window.scrollTo(0, 0); return 1;`);
  await shot("phone-es-top.png", { x: 0, y: 0, width: 390, height: 844 });
  const r = await b.rect(".bench");
  await shot("phone-es-receipt.png", { x: 0, y: r.y, width: 390, height: 844 });
} finally {
  b.close();
}
