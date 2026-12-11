/* eslint-disable no-restricted-globals */
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import { precacheAndRoute, matchPrecache } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { NetworkFirst, StaleWhileRevalidate } from "workbox-strategies";

clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);

const fileExtensionRegexp = new RegExp("/[^/?]+\\.[^/]+$");
const NAVIGATION_STRATEGY = new NetworkFirst({
  cacheName: "pages",
  networkTimeoutSeconds: 5,
  plugins: [new ExpirationPlugin({ maxEntries: 5 })],
});
registerRoute(
  ({ request, url }) => {
    if (request.mode !== "navigate") {
      return false;
    }
    if (url.pathname.startsWith("/_")) {
      return false;
    }
    // Ne jamais servir index.html pour l’API / uploads (preview iframe, téléchargements…).
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/uploads/") ||
      url.pathname.includes("/preview") ||
      url.pathname.includes("/download")
    ) {
      return false;
    }
    if (url.pathname.match(fileExtensionRegexp)) {
      return false;
    }
    return true;
  },
  // The page comes from the server when it answers: it always lists the scripts that exist
  // there now. The copy kept by the worker is only for when the server is unreachable;
  // serving it first sent old script names after each build and blanked the page.
  async (options) => {
    try {
      return await NAVIGATION_STRATEGY.handle(options);
    } catch {
      const shell = await matchPrecache(`${import.meta.env.BASE_URL}index.html`);
      return shell || Response.error();
    }
  },
);

registerRoute(
  ({ url }) =>
    url.origin === self.location.origin && /\.(?:png|jpg|jpeg|svg|gif|webp)$/i.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: "images",
    plugins: [new ExpirationPlugin({ maxEntries: 50 })],
  }),
);

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
