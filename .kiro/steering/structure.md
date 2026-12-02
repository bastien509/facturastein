---
inclusion: always
---

# FACTURASTEIN: repository structure

The workspace root (`factura/`) is the repo root. npm workspaces: `packages/*`, `apps/*`.

```
.
├── .kiro/                       committed, never ignored (hackathon rule)
│   ├── steering/                product.md, tech.md, structure.md
│   ├── specs/facturastein/      requirements.md, design.md, tasks.md
│   ├── hooks/                   agent hooks (created with createHook)
│   ├── agents/                  custom agent definitions (JSON)
│   ├── powers/                  local power, if we author one
│   └── settings/mcp.json        registers packages/mcp-rnc
├── packages/
│   ├── core/                    pure engine: invoice model, ITBIS math, e-CF 31/32 builder,
│   │                            XSD validation, XMLDSig sign/verify, security code, QR URL,
│   │                            ESC/POS encoder, ticket text, Spanish reply templates
│   ├── mcp-rnc/                 MCP server: rnc_lookup, validate_id, search_by_name
│   ├── ai/                      model adapters: Claude extractor (structured outputs), OpenAI
│   │                            transcriber, mock fallback; keys only from the server env
│   └── cli/                     `facturastein` CLI: from-text, sign, verify, print, crew-review
├── crew/                        crew manifest + agent prompts (Extractor, Contador,
│                                Auditor DGII, Escritor) and how to run them with Kiro Crew
├── apps/
│   └── web/                     Vite + React UI (Spanish) + small Node API (extraction,
│                                transcription). Chat with voice note, receipt preview, dashboard
├── data/
│   ├── dgii/xsd/                official XSDs, unmodified, committed (+ SOURCES.md)
│   ├── dgii/pdf|legal|txt/      downloaded documents, IGNORED
│   ├── rnc/                     public RNC dataset, IGNORED, never committed
│   └── fixtures/                synthetic RNC sample, sample voice-note transcripts, golden XML
├── docs/
│   ├── research.md             sources and findings (Step 1)
│   ├── kiro-journal.md         real dev journal
│   ├── KIRO.md                 answers to the Kiro questions in the hackathon rules (Step 5)
│   ├── DEVPOST.md              submission text (Step 5)
│   └── demo-script.md          under-3-minute video script (Step 5)
├── scripts/                     fetch-dgii-docs, fetch-rnc, gen-test-cert, scan-secrets
├── LICENSE                      MIT
├── README.md
└── .gitignore                   must never list .kiro
```

## Dependency direction

`apps/web` and `packages/cli` depend on `packages/core`. `packages/mcp-rnc` depends only on a tiny shared ID-validation module exported by `core` (`@facturastein/core/ids`). `core` depends on nothing in this repo. The web API calls the MCP server logic through the same exported functions, not by spawning processes.

## Package names

`@facturastein/core`, `@facturastein/mcp-rnc`, `@facturastein/ai`, `@facturastein/cli`, `@facturastein/web`.

## Where things go

- A new DGII rule: code in `core`, test in `core`, citation added to `docs/research.md`.
- A new Kiro feature used: a dated entry in `docs/kiro-journal.md`, and a line in `docs/KIRO.md`.
- Generated files (certificates, extracted RNC data, ESC/POS dumps) go in ignored folders only.
