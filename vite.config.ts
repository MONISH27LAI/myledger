import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";

/**
 * The browser itself blocks the built app from contacting any other server or
 * running injected code. Left out of `npm run dev`, which needs a live socket.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function privacyPolicy(): Plugin {
  return {
    name: "daybook-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    ],
  };
}

/** Writes sw.js with the exact list of built files, so the app opens offline. */
function offline(): Plugin {
  return {
    name: "daybook-offline",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const publicFiles = readdirSync("public");
      const built = Object.keys(bundle).filter((f) => f !== "index.html");
      const hash = createHash("sha256");
      for (const item of Object.values(bundle)) hash.update(item.type === "chunk" ? item.code : item.source);
      for (const file of publicFiles) hash.update(readFileSync(`public/${file}`));
      const template = readFileSync("src/sw.template.js", "utf8");
      hash.update(template);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace("__VERSION__", hash.digest("hex").slice(0, 12))
          .replace("__FILES__", JSON.stringify(["./", ...built, ...publicFiles])),
      });
    },
  };
}

export default defineConfig({
  // Relative paths let the same build run at a domain root or under /repository/.
  base: "./",
  plugins: [react(), privacyPolicy(), offline()],
  build: { target: "safari16.4" },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
