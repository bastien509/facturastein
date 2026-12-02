# Demo video script (target 2:45, hard limit 3:00)

Rule for the first minute: a judge must know the **problem**, **who it is for**, **what it does** and **see the product** before 1:00. Footage: the live site, https://facturastein.com, desktop 1440 wide, plus the phone view. Narration in English, calm, first person plural. Burned-in captions (SRT) for every line.

| Time | Picture | Narration |
|---|---|---|
| 0:00-0:12 | Title card on the dark lab background: bolt logo, "Facturastein", small "TEST - NOT SENT TO DGII" pill. Then a still of a colmado counter (illustration or stock, no real faces) | "In the Dominican Republic, every business now has to issue electronic invoices. For small shops, the deadline was November 15th, 2026." |
| 0:12-0:28 | Doña Carmen persona card: "Colmado in Santiago. WhatsApp, a notebook, a cheap receipt printer. No accountant." | "Meet Doña Carmen. She runs a corner shop in Santiago. She sells all day, she answers on WhatsApp, and she does not have an accountant or accounting software." |
| 0:28-0:45 | The live site, English. The intro panel, then the chat. Click "Sale to a hardware store". The strip lights stage by stage | "Facturastein lets her send the sale the way she already talks. Here: two cases of Presidente and a bag of rice, sold to a hardware store, with its tax ID." |
| 0:45-1:00 | The signed receipt appears; the green "Signature verified" | "Seconds later she has an e-invoice in the tax authority's own XML format, signed with a test certificate, checked against the official schema, and a receipt ready for her thermal printer." |
| 1:00-1:20 | Zoom on the crew chips: Extractor, Contador, Auditor DGII, Escritor | "Behind it is a crew. The AI only reads the message. It never does the math. The Contador recounts every peso on its own. The Auditor checks the signature, the schema, and looks the buyer up in the DGII's public registry." |
| 1:20-1:38 | Click "Tamper one byte". The receipt cracks red, "MontoTotal changed from 4682.50 to 5682.50. The Contador caught it too." | "And it can prove it. Change one byte of the signed invoice, and the signature breaks. The Contador catches it too, independently." |
| 1:38-1:55 | Type a free sale in English: "a guy bought 6 cold Presidentes, 150 each, paid with card". Then click "A price is missing": the bot asks | "You can type anything. If a price is missing, it asks. It never invents a number on a tax document." |
| 1:55-2:20 | Kiro: the steering files, `tasks.md` with ticks, the hook JSON, `hooks.log` showing the red run on `=/Signature>`, `.kiro/settings/mcp.json`, the agents folder | "We built it with Kiro. Steering set the rules. The spec became 49 tasks and our property tests. An agent hook runs the tests on every save, and it caught a real signature bug on its own. We wrote an MCP server over the 800,000-record DGII registry." |
| 2:20-2:35 | Phone, Spanish UI, receipt; the dashboard; README measured-results table | "It works on her phone, in Spanish. 125 tests, a thousand random invoices signed and verified, and zero accessibility violations." |
| 2:35-2:45 | End card: facturastein.com, GitHub URL, "TEST documents. Nothing is sent to the DGII." | "Facturastein. Talk to it like WhatsApp. Get an invoice that holds up. Try it at facturastein dot com." |

## Honesty checks for the video

- Say "test certificate" or "TEST" at least once on screen (the pill is always visible).
- Never say or show "approved by the DGII", "accepted" or "sent to the DGII".
- Only synthetic data: Ferretería Juan, RNC 9-99-00002-2 (999xxxxx range), Doña Carmen (persona).
- If a Kiro shot is not real yet (Crew run, Kiro calling MCP), do not show it.

## Production notes

- Record with reduced motion **off** so the strip and the crack animate.
- Clear the browser ledger first (Clear button) so the dashboard starts at 1 and 2.
- Voice: the same pipeline as the earlier hackathon videos (ElevenLabs voice, HTML motion timeline, scripted browser capture).
