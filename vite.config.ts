import { stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { defineConfig } from "vite-plus";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
    {
      name: "offline-shell",
      enforce: "post",
      apply: "build",
      generateBundle(_, bundle) {
        const assets = [
          "index.html",
          "font.woff2",
          ...Object.keys(bundle).filter((name) => /\.(js|css)$/.test(name)),
        ];
        const version = createHash("sha256").update(JSON.stringify(assets)).digest("hex");
        const worker = readFileSync(new URL("./src/offline.ts", import.meta.url), "utf8");
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source:
            `self.assets = ${JSON.stringify(assets)}; self.version = "${version}";\n` +
            stripTypeScriptTypes(worker),
        });
      },
    },
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
