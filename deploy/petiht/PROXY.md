# Deploy: petiht.com/facturastein

How the public demo runs (no login):

```
browser -> petiht.com/facturastein/        (static build of apps/web, Hostinger)
        -> petiht.com/facturastein/api/*   (api.php, a dumb proxy; adds the proxy secret + client IP)
        -> Node server (apps/web/server)   (PM2 on the VPS, 127.0.0.1:4091, PROXY_SECRET set)
```

- The Node server refuses `/api/*` without the right `X-Facturastein-Proxy` header, and only then trusts `X-Forwarded-For` for the per-IP rate limit.
- `facturastein-proxy-config.php` sits one level above `public_html` and is never committed.
- AI keys (`ANTHROPIC_API_KEY`, optional `OPENAI_API_KEY` for voice) exist only in the Node server's environment. Without them the server runs the deterministic mock extractor and the page says so.
- The server keeps no invoices. The TEST certificate is generated on first start into `.secrets/` on the server.
