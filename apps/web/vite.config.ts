import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // Monaco is loaded on demand as source ESM together with its own `?worker` imports;
    // excluding it keeps dev pre-bundling from touching the worker entry points.
    exclude: ["monaco-editor"],
  },
  build: {
    // Monaco is a deliberate, lazily loaded chunk (only fetched when a desktop user opens
    // a text file); the entry bundle itself stays free of Monaco.
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        // Keep the editor chunk at a stable URL so the loader can preflight it before
        // import(); see src/components/monaco/loader.ts for why.
        chunkFileNames: (chunk) =>
          chunk.name === "MonacoCodeEditor" ? "assets/monaco-editor.js" : "assets/[name]-[hash].js",
      },
    },
  },
  server: {
    port: 5173,
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/ai.config.json", "**/.data/**"],
    },
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
});
