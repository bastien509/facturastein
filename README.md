# FACTURASTEIN

Voice note in, signed e-invoice out, ticket on a thermal printer.

Facturastein turns a Dominican shop owner's voice note or message into an electronic invoice (e-CF type 31 or 32) in the DGII format, signs it with W3C XMLDSig (RSA + SHA-256) using a **test certificate**, validates it against the official DGII XSD, and prints a ticket with a QR and security code through ESC/POS.

Entry for the Kiroween 2026 hackathon, category Frankenstein.

> **Honesty:** nothing is sent to DGII. Output is "certification-ready, signed with a test certificate". It is not approved by DGII and has no tax validity.

**Documented assumption:** the 6-character security code printed under the QR is built as the first 6 characters of the XMLDSig `SignatureValue`. DGII documents say "first six digits of the hash of the SignatureValue" without defining the hash; this reading is our assumption and is not confirmed by DGII.

Status: Step 1 of 5 (research, steering, spec). No application code yet.

- Research and sources: [docs/research.md](docs/research.md)
- Spec: [.kiro/specs/facturastein](.kiro/specs/facturastein)
- Dev journal: [docs/kiro-journal.md](docs/kiro-journal.md)

License: MIT (see [LICENSE](LICENSE)). A fuller README comes in Step 5.
