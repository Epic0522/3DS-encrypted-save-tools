import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  build: {
    outDir: "dist-standalone",
    emptyOutDir: true,
    rollupOptions: { input: path.resolve(import.meta.dirname, "standalone/index.html") },
  },
});
