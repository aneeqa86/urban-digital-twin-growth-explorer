import { defineConfig } from "vite";

// Plain static SPA build. Output goes to dist/ (Vercel "Other" framework preset).
export default defineConfig({
  server: {
    open: false,
    port: 5173,
  },
  preview: {
    open: false,
  },
  build: {
    outDir: "dist",
    target: "es2022",
    sourcemap: false,
    // The ArcGIS core API ships large lazily-loaded chunks by design; the app's own
    // initial bundle is kept small by dynamic imports (see docs/ARCHITECTURE.md).
    chunkSizeWarningLimit: 6000,
  },
});
