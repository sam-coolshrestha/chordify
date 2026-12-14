import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  publicDir: "public",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        background: resolve(projectRoot, "src/background.ts"),
        content: resolve(projectRoot, "src/content.ts"),
        offscreen: resolve(projectRoot, "offscreen.html"),
      },
      output: {
        entryFileNames: "[name].js",
      },
    },
  },
});
