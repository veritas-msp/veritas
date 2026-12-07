import { defineConfig, transformWithOxc } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import iconBundlePlugin from "./iconBundlePlugin.mjs";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const { version: APP_VERSION } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);

// Browsers that installed the production service worker keep asking for it in
// development too. Serve a worker that clears its caches and unregisters itself
// (without reloading the open tabs: the next manual reload is served normally).
const RESET_WORKER = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.clients.claim();
    await self.registration.unregister();
  })());
});
`;

// version.json: the version actually deployed. Before offering "new version available",
// the app compares it with its own version (a rebuild without a release changes the
// service worker file, but not this version). Not precached (globPatterns: js/css/html).
const emitVersionFile = {
  name: "veritas:version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "version.json",
      source: JSON.stringify({ version: APP_VERSION }),
    });
  },
};

const resetServiceWorkerInDev = {
  name: "veritas:reset-service-worker",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/service-worker.js", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.end(RESET_WORKER);
    });
  },
};

// Application sources use JSX in .js files (CRA convention). Compile that JSX
// first; plugin-react then adds Fast Refresh to the resulting plain JavaScript.
const SOURCE_JS = /\/src\/.*\.js$/;
const jsxInJs = {
  name: "veritas:jsx-in-js",
  enforce: "pre",
  async transform(code, id) {
    const file = id.split("?")[0];
    if (!SOURCE_JS.test(file) || file.includes("node_modules")) return null;
    const result = await transformWithOxc(code, file, {
      lang: "jsx",
      jsx: { runtime: "automatic", development: this.environment.mode === "dev" },
    });
    return { code: result.code, map: result.map };
  },
};

export default defineConfig({
  // Keep the variable names the backend setup wizard, Docker and CI already write.
  envPrefix: ["VITE_", "REACT_APP_"],
  define: {
    // Sent with error reports, to know which release an error comes from.
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(APP_VERSION),
  },
  css: {
    modules: {
      // Same class names as Create React App: "File_class__hash". The Olive, Miami and
      // Windows XP skins (src/styles) target components through these names
      // ([class*="_page__"], [class*="modal__"]…).
      generateScopedName(name, filename) {
        const base = path.basename(filename).replace(/(\.module)?\.(css|scss|sass)$/, "");
        const file = base === "index" ? path.basename(path.dirname(filename)) : base;
        const relative = path
          .relative(import.meta.dirname, filename)
          .split(path.sep)
          .join("/");
        const hash = createHash("md5")
          .update(relative + name)
          .digest("base64url")
          .slice(0, 5);
        return `${file.replace(/[^\w-]/g, "_")}_${name}__${hash}`;
      },
    },
  },
  plugins: [
    jsxInJs,
    iconBundlePlugin(),
    react(),
    resetServiceWorkerInDev,
    emitVersionFile,
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "service-worker.js",
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html}"],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: [
      // One moment instance for the whole app: the ESM build, which the locale files in
      // moment/dist/locale register on. With the UMD build the locales landed on another
      // copy and the planning stayed in English.
      { find: /^moment$/, replacement: "moment/dist/moment.js" },
    ],
  },
  server: {
    port: 3000,
    strictPort: true,
  },
  test: {
    include: ["src/**/*.test.{js,ts,tsx}"],
    environment: "jsdom",
  },
  build: {
    // Same layout as the former CRA build: the backend serves frontend/build and
    // nginx caches /static/ aggressively.
    outDir: "build",
    assetsDir: "static",
    sourcemap: false,
    chunkSizeWarningLimit: 4096,
  },
});
