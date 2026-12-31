import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The hub the dev server proxies to; the build is served by that same hub under /app (same origin, no CORS).
const hub = process.env.KANOPAI_HUB_URL ?? "http://localhost:3000";

const BPMN_LIBRARIES =
  /[\\/]node_modules[\\/](?:\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(bpmn-js|bpmn-moddle|diagram-js|diagram-js-minimap|diagram-js-direct-editing|moddle|moddle-xml|min-dash|min-dom|tiny-svg|didi|saxen|path-intersection|object-refs|ids|hammerjs|inherits-browser|htm)[\\/]/;

export default defineConfig({
  base: "/app/",
  plugins: [react()],
  resolve: {
    alias: {
      // Types and constants only: the contract files are pure TypeScript, bundled, never a runtime dependency.
      "@kanopai/server/contract": fileURLToPath(new URL("../server/src/contract/index.ts", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/mcp": hub,
      "/health": hub,
      "/app/api": hub,
      "/app/keys": hub,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // bpmn-js and the libraries only it uses: one named chunk, imported only by LazyBpmnViewer (the processus
        // form of an opened view), so that the local check can see it is not in the entry.
        manualChunks: (id) => (BPMN_LIBRARIES.test(id) ? "bpmn" : undefined),
      },
    },
  },
});
