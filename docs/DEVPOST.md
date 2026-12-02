# Devpost fields (copy and paste)

## Project name

Facturastein

## Elevator pitch (under 200 characters)

A Dominican shop owner sends a sale like a WhatsApp message. Facturastein turns it into a signed e-invoice in the tax authority's format and a thermal receipt, in seconds.

## Category

Frankenstein (also entering Best Startup)

## Try it out

- Live demo, no login: https://facturastein.com
- Code: https://github.com/bastien509/facturastein
- Video: (YouTube link)

## About the project (under 600 words)

### Inspiration

In the Dominican Republic, Law 32-23 says every business must issue electronic invoices. The deadline for small shops was November 15, 2026. I kept thinking about the colmado on the corner: a notebook, WhatsApp, a cheap receipt printer, and no accountant. Those owners already talk their sales out loud. So I asked: what if that message *was* the invoice?

### What it does

You type or say the sale: "two cases of Presidente at 1200 and a bag of rice to Ferretería Juan, RNC…". Facturastein reads it, builds the e-CF in the DGII's own XML format, signs it with XMLDSig, checks it against the official schema, and prints a receipt with a QR code. A small crew checks every invoice. The Contador recounts every peso on its own. The Auditor DGII verifies the signature and the schema and looks the buyer up in the DGII's public registry. The Escritor writes the reply. If a price is missing, it asks instead of guessing. Press "Tamper one byte" and the receipt cracks red, because the signature breaks.

Everything is a TEST document with a test certificate. Nothing goes to the DGII, and the app says so on every screen.

### How I built it (and how Kiro helped)

It's a real Frankenstein: Claude for language, a government XML standard, RSA signatures, an 800,000-record government text file, and 1990s printer bytes, stitched into one web app.

Kiro started everything. **Steering** set the rules: money in integer cents, the AI never does tax math, and an honesty rule we enforce with a script. The **spec** gave 68 requirements and 49 tasks, and its invariants became our **property-based tests**. Those caught bugs unit tests never would: a damaged certificate that still verified, and a broken `</Signature>` tag that still passed. An **agent hook** runs the tests on every save, and it caught the tag bug by itself. I wrote an **MCP server** over the DGII registry, because no model can hold a 92 MB file, and the RNC check digit alone misses 3.2% of typos. Six **custom agents** mirror the crew roles. I didn't use the Kiro CLI or powers.

Honest part: Kiro's built-in shell crashed halfway through, so I used Claude Code to run tests and finish the web app, following Kiro's spec. It's all in the journal in the repo.

### Challenges

One official DGII schema doesn't even compile: a type name has a leading space. The schema also requires the signature *inside* the document, so you can only validate after signing. And the registry file has records broken across three lines.

### Accomplishments

125 tests, 1,000 random invoices signed and verified, every single byte of a signed invoice tamper-tested, zero accessibility violations, and real Claude answering on the live site in 2 to 5 seconds.

### What I learned

Let the AI read, and let code count. Property tests found the bugs I was sure weren't there.

### What's next

WhatsApp Business intake, a real certificate per shop, DGII certification, and a pilot with a colmado in Santiago, sold as a monthly plan through Petiht.

## Built with

TypeScript, Node.js, React, Vite, Hono, Claude API (claude-opus-5-5), OpenAI Whisper, xml-crypto, node-forge, xmllint-wasm (libxml2), fast-xml-parser, zod, fast-check, Vitest, Model Context Protocol (MCP), ESC/POS, IndexedDB, nginx, PM2, Let's Encrypt, Kiro (specs, steering, hooks, MCP, custom agents), Claude Code

## Testing instructions for judges

No login. Open https://facturastein.com. It is in English (click ES for Spanish).

1. Click **Sale to a hardware store**. You get a signed tax-credit invoice for RD$4,682.50 and a green "signature verified".
2. Click **Tamper one byte**. The receipt cracks red, and both the signature check and the Contador catch it.
3. Type your own sale in English or Spanish, e.g. "Sold 3 bottles of rum at 450 and a pound of cheese at 280, cash".
4. Click **A price is missing**. It asks for the price.

The demo buttons still work if the AI is down (the page then says "offline demo"). To run it locally: `npm ci && npm test && npm run web:build && npm run web:start`.
