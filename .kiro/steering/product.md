---
inclusion: always
---

# FACTURASTEIN: product

Hackathon: Kiroween 2026 (Devpost), category **Frankenstein**. Build window 30 Oct - 4 Dec 2026. Deadline: **Friday 4 December 2026, 2:00 pm PT**. Everything is built from scratch inside this repo.

## One sentence

Facturastein turns a Dominican shop owner's voice note or WhatsApp-style message into a valid, digitally signed electronic invoice (e-CF) in the official DGII format, and prints a ticket on a cheap thermal receipt printer.

## Problem

Ley 32-23 makes electronic invoicing (factura electrónica, e-CF) mandatory for all taxpayers in the Dominican Republic. The legal deadline for small and micro taxpayers was 15 May 2026, extended by Aviso 06-26 to 15 November 2026 (sources in `docs/research.md`, section 3). Since 16 November 2026 DGII says it is not fining those taxpayers for now and has announced new terms for Q1 2027. The obligation did not go away. **Never claim that fines are being applied now.**

Owners of colmados, ferreterías and salons:

- sell all day, hands busy, and talk to customers and suppliers on WhatsApp;
- cannot pay for accounting software or a developer;
- do not know what XSD, XMLDSig or ITBIS-per-rate-group means.

## Audience

Micro and small businesses in the Dominican Republic. UI language: **Spanish first** (Dominican Spanish, informal "tú/usted" mix is fine, short sentences). Hackathon docs (README, DEVPOST, KIRO.md): English.

## Persona

**Doña Carmen**, 54, runs a colmado in Santiago de los Caballeros. Sells beer, rice, oil, phone credit. Uses WhatsApp voice notes with her suppliers. Has a 58 mm thermal printer next to the register (the kind that prints receipts for card terminals). She does not type invoices.

## What the product does

Input (Dominican Spanish, voice note transcribed or typed):

> "Le vendí dos cajas de Presidente y un saco de arroz a Ferretería Juan, RNC 1-01-XXXXX-X, pagó en efectivo."

Output:

1. Structured invoice (strict JSON) with items, quantities, unit prices, buyer, payment method.
2. e-CF XML: type **31** (Crédito Fiscal) when the buyer has an RNC, type **32** (Consumo) for a final consumer. ITBIS computed per DGII rules.
3. XSD-validated against the official DGII schema and signed with W3C XMLDSig (RSA + SHA-256) using a **test certificate**.
4. Security code and QR, then ESC/POS bytes for the thermal printer plus an on-screen ticket preview.
5. A short WhatsApp-style reply in Spanish ("Listo, doña Carmen...").

If something is missing or ambiguous (price unknown, RNC invalid, price with or without ITBIS), the system **asks**. It never guesses a number that goes into a tax document.

## The Frankenstein angle

We stitch together parts that were never meant to meet:

- casual voice notes
- AI extraction
- government XML with digital signatures
- DGII's public RNC dataset, exposed through our own MCP server
- 1990s ESC/POS thermal printers

Spooky elements must serve the function (see `tech.md`, design rules). The monster metaphor: a messy human sentence goes in, a rigid, signed, regulated document comes out, and the seams are visible and checked by a crew of specialist agents.

## Demo story: "Doña Carmen, the grace period is ending"

Tone: warm, a little dark-humored, never mocking the shop owner or the tax authority.

1. Night. Doña Carmen's colmado. The small-taxpayer deadline (15 Nov 2026) has passed. DGII is not fining yet and has promised new terms for Q1 2027, but everyone knows the grace period is ending. Doña Carmen still writes invoices by hand and her paper receipt book is almost full. Never say that fines are being applied now.
2. She records a voice note. The Extractor agent (AI) turns it into JSON. The RNC MCP server checks the buyer's RNC.
3. The crew reviews: Contador (tax math) recomputes, Auditor DGII checks XSD, signature and RNC, Escritor writes the reply.
4. The ticket prints. QR and security code are visible. A banner says "PRUEBA, no enviado a DGII".
5. A tampered copy (one byte changed) fails verification on screen. This is the "lightning" moment.
6. The dashboard shows the day's invoices and ITBIS totals.

The demo uses **synthetic businesses and synthetic RNCs only** (valid check digits, not real taxpayers). The video must stay under 3 minutes.

## Honesty rule (non-negotiable)

- We do **not** send anything to DGII production, certification or pre-certification services.
- We say: "certification-ready, signed with a test certificate".
- We **never** claim DGII approval, authorization, homologation or that the invoice is legally valid for tax credit.
- Every ticket, preview and UI screen that shows an invoice carries the visible text "PRUEBA - NO ENVIADO A DGII". Inside the XML the same text goes in the optional `InformacionAdicionalEmisor` field.
- The e-NCF sequence, its expiry date and the issuer RNC are test values, labelled as such.
- If a README or Devpost sentence cannot be traced to `docs/research.md` or to a test, it is removed.

## Business model

A **monthly plan per shop**, sold by **Petiht** (petiht.com). Price is not defined in this repo; do not invent one. Honest positioning: DGII offers a free invoicer ("Facturador Gratuito"). Our pitch is the channel (voice and WhatsApp), the thermal ticket, and assisted validation, not "the only way to comply". A real paid product would need a DGII-accepted certificate flow and DGII certification; both are out of scope for the hackathon and listed as next steps.

## Out of scope for the hackathon

Sending to DGII, receiving e-CF, credit and debit notes, contingency mode, multi-currency, additional taxes (ISC), real WhatsApp Business API integration (the chat UI is "WhatsApp-style"), user accounts and payments.

## Do NOT

- frame anything around Haiti;
- use real taxpayer data, real voice recordings of real people, or screenshots of the DGII dataset;
- present the test certificate or the QR as valid for DGII.
