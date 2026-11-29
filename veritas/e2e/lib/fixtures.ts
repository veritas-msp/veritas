import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ADMIN_STATE, readAccounts, signIn } from "./instance.ts";

/** Errors the page reports; requests the user was not allowed to make are expected. */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/status of (401|403|404)|Failed to load resource|net::ERR_/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

/**
 * Browser with the menu tours already seen: they open over the page on a first visit and
 * would intercept clicks. (The instance-wide "premiers pas" is completed by global setup.)
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        const value = getItem.call(this, key);
        if (value === null && /^veritas_(sidebar|client_portal)_guide_/.test(key)) {
          return JSON.stringify({ completed: true });
        }
        return value;
      };
    });
    await use(context);
  },
});

/** Signed-in administrator. */
export const adminTest = test.extend({
  storageState: ADMIN_STATE,
});

/** Signed-in collaborator whose profile only has the Support page. */
export const supportTest = test.extend({
  context: async ({ context, baseURL }, use) => {
    const cookie = await signIn(readAccounts().support);
    await context.addCookies([
      { name: "token", value: cookie.slice("token=".length), url: baseURL! },
    ]);
    await use(context);
  },
});

export { expect };
