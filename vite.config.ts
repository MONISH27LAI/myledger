import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";

/**
 * The browser itself refuses to run any code that is not part of the built app.
 * It may contact any https address, because people can back up to a server of
 * their own. Left out of `npm run dev`, which needs a live socket.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self' https:",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function privacyPolicy(): Plugin {
  return {
    name: "myledger-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    ],
  };
}

/** Writes sw.js with the exact list of built files, so the app opens offline. */
function offline(): Plugin {
  return {
    name: "myledger-offline",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      // Names with an underscore are instructions for the host, not files it serves. Only other sites show the share picture.
      const names = readdirSync("public").filter((f) => !f.startsWith("_") && f !== "share.jpg");
      // A folder is a page of its own, saved under the address people open.
      const isPage = (name: string) => existsSync(`public/${name}/index.html`);
      const publicFiles = names.map((f) => (isPage(f) ? `${f}/` : f));
      const built = Object.keys(bundle).filter((f) => f !== "index.html");
      const hash = createHash("sha256");
      for (const item of Object.values(bundle)) hash.update(item.type === "chunk" ? item.code : item.source);
      for (const f of names) hash.update(readFileSync(`public/${isPage(f) ? `${f}/index.html` : f}`));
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
