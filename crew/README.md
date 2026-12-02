# Facturastein crew

Two layers, stated honestly (design.md section 6):

1. **Runtime pipeline**: what the web app and the CLI run on every invoice. Code in `packages/core/src/crew.ts` and `pipeline.ts`. The Extractor calls a model (or the deterministic mock); Contador and Auditor DGII are deterministic code; the Escritor uses templates. The model never does tax math.
2. **Kiro agents**: one custom agent JSON per role in `.kiro/agents/`, plus two development reviewers. They run the same CLI and MCP tools, for development-time review and the crew part of the demo. The web app does not shell out to Kiro Crew.

| Agent (`.kiro/agents/`) | Role | Tools |
|---|---|---|
| `facturastein-extractor` | Message to strict draft JSON; never invents prices or RNCs | `fs_read`, MCP `validate_id` |
| `facturastein-contador` | Runs `crew-review`, reports the recount (1 cent = block) | `fs_read`, `execute_bash` |
| `facturastein-auditor` | `verify` + `crew-review` + MCP `rnc_lookup` | `fs_read`, `execute_bash`, MCP |
| `facturastein-escritor` | Short Spanish reply; always "PRUEBA", never "aprobado" | `fs_read` |
| `facturastein-dgii-reviewer` | Dev review of the engine against `docs/research.md` | `fs_read`, `execute_bash` |
| `facturastein-security-reviewer` | Dev review: secrets, injection, caps, privacy, honesty | `fs_read`, `execute_bash` |

Every agent loads `.kiro/steering/**/*.md` and is read-only except for running the CLI and tests. Agents that use the RNC registry start `facturastein-rnc` themselves (`mcpServers` in the JSON). The same server is registered for the IDE in `.kiro/settings/mcp.json`.

## Run them with Kiro Crew (Windows, kirocrew 0.13.1)

`kirocrew` is not on PATH on the dev machine; run it from PowerShell with its full path (docs/research.md section 6). From the repo root:

```powershell
& "$env:USERPROFILE\.kiro\crew\kirocrew-bin\kirocrew.cmd" agent create --name facturastein-auditor --kiro-agent facturastein-auditor
& "$env:USERPROFILE\.kiro\crew\kirocrew-bin\kirocrew.cmd" spawn run --agent facturastein-auditor "Audit out/E310000000001.xml and report every finding"
```

First make a sample with `npm run cli -- from-text "Le vendí dos cajas de Presidente a 1200 y un saco de arroz a 1850.50 a Ferretería Juan, RNC 9-99-00002-2, pagó en efectivo" --out out`.

The development reviewers run the same way (`--kiro-agent facturastein-security-reviewer`, `facturastein-dgii-reviewer`). What each run actually found, including failures, goes in `docs/kiro-journal.md` (CRW-4, T3.10). Nothing in this file claims a run happened; the journal does.
