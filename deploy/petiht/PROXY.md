# Deploy: petiht.com/facturastein

How the public demo runs (no login):

```
browser -> petiht.com/facturastein/        (static build of apps/web, Hostinger)
        -> petiht.com/facturastein/api/*   (api.php, a dumb proxy; adds the proxy secret + client IP)
        -> Node server (apps/web/server)   (PM2 on the VPS, 127.0.0.1:4091, PROXY_SECRET set)
```

- The Node server refuses `/api/*` without the right `X-Facturastein-Proxy` header, and only then trusts `X-Forwarded-For` for the per-IP rate limit. Without a secret, the header is trusted only when the TCP peer is loopback (nginx on the same host, as on facturastein.com), and then only its rightmost entry; otherwise the socket address is the key (Kiro security pass, 2 Dec 2026).
- `facturastein-proxy-config.php` sits one level above `public_html` and is never committed.
- AI keys (`ANTHROPIC_API_KEY`, optional `OPENAI_API_KEY` for voice) exist only in the Node server's environment. Without them the server runs the deterministic mock extractor and the page says so.
- The server keeps no invoices. The TEST certificate is generated on first start into `.secrets/` on the server.
