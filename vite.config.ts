import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "::1" || h.endsWith(".local")) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function sourceProxyPlugin(): Plugin {
  return {
    name: "gmcl-source-proxy",
    configureServer(server) {
      server.middlewares.use("/api/source-proxy", async (req, res) => {
        try {
          const parsedReq = new URL(req.url ?? "", "http://localhost");
          const target = parsedReq.searchParams.get("url");
          if (!target) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Paramètre url manquant" }));
            return;
          }

          let targetUrl: URL;
          try {
            targetUrl = new URL(target);
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "URL invalide" }));
            return;
          }

          if (
            (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") ||
            isPrivateOrLocalHost(targetUrl.hostname)
          ) {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: "Hôte non autorisé" }));
            return;
          }

          const headers: Record<string, string> = {
            Accept: "application/json, text/plain, */*",
            "User-Agent": "GMCL-SourceIndexer/1.0",
          };
          const ifNoneMatch = req.headers["if-none-match"];
          if (typeof ifNoneMatch === "string") headers["If-None-Match"] = ifNoneMatch;
          const ifModifiedSince = req.headers["if-modified-since"];
          if (typeof ifModifiedSince === "string") headers["If-Modified-Since"] = ifModifiedSince;

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25_000);
          const upstream = await fetch(targetUrl.toString(), {
            headers,
            signal: controller.signal,
            redirect: "follow",
          }).finally(() => clearTimeout(timer));

          res.statusCode = upstream.status;
          const ct = upstream.headers.get("content-type");
          if (ct) res.setHeader("Content-Type", ct);
          const etag = upstream.headers.get("etag");
          if (etag) res.setHeader("ETag", etag);
          const lastMod = upstream.headers.get("last-modified");
          if (lastMod) res.setHeader("Last-Modified", lastMod);
          const contentLen = upstream.headers.get("content-length");
          if (contentLen) res.setHeader("Content-Length", contentLen);
          res.setHeader("Cache-Control", "no-store");

          if (upstream.status === 304 || !upstream.body) {
            res.end();
            return;
          }

          const reader = upstream.body.getReader();
          let total = 0;
          const MAX_BYTES = 55 * 1024 * 1024;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_BYTES) {
              reader.cancel().catch(() => {});
              res.destroy(new Error("Payload trop volumineux (>55 Mo)"));
              return;
            }
            res.write(Buffer.from(value));
          }
          res.end();
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : "Erreur proxy source",
              })
            );
          } else {
            res.end();
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), sourceProxyPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "zustand"],
          "vendor-ui": ["@heroui/react", "framer-motion"],
          "vendor-charts": ["recharts"],
          "vendor-media": ["hls.js"],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: true,
    proxy: {
      "/api/steam-store": {
        target: "https://store.steampowered.com/api",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/steam-store/, ""),
      },
      "/api/steam-web": {
        target: "https://api.steampowered.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/steam-web/, ""),
      },
      "/api/steam-search": {
        target: "https://store.steampowered.com/search/results",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/steam-search/, ""),
      },
      "/api/steamspy": {
        target: "https://steamspy.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/steamspy/, "/api.php"),
      },
    },
  },
});
