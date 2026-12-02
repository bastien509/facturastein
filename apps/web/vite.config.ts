import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// base "./": the page works under any path (petiht.com/factura/ or a subdomain root).
// In dev, /api is proxied to the Hono server (npm run dev:api, port 4091).
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5191, proxy: { "/api": "http://127.0.0.1:4091" } },
  build: { outDir: "dist", emptyOutDir: true },
  test: { include: ["test/**/*.test.ts"], testTimeout: 60_000 },
});
