# Deploy

**Live:** https://facturastein.com (no login).

```
browser -> nginx (facturastein.com, Let's Encrypt, HSTS) -> Node (apps/web/server, PM2 "facturastein", 127.0.0.1:4091)
                                                            serves apps/web/dist + /api/*
```

- One Node process serves the built page and the API. It keeps no invoices (they live in the visitor's browser).
- nginx overwrites `X-Forwarded-For` with the client address; the app rate-limits on it (30 requests / 5 min per IP).
- Env: `PORT=4091 HOST=127.0.0.1 RNC_SOURCE=fixture`. Optional `ANTHROPIC_API_KEY` (Claude extractor) and `OPENAI_API_KEY` (voice notes) are read from files in `.secrets/` on the server by the server-only PM2 file. Without them the deterministic mock runs and the page says "offline demo (no AI)".
- The TEST certificate is generated on first start into `.secrets/`.
- Build `apps/web/dist` where the lockfile's native bindings match (the lockfile is made on Windows; npm's optional-dependency bug leaves Linux without rolldown's binding), then copy `dist/` to the server.

`deploy/petiht/` is the earlier petiht.com/facturastein PHP proxy plan (secret-gated). Not used since the project got its own domain; kept because `PROXY_SECRET` support stays in the server.
