import { addCollection } from "@iconify/react";
import iconSets from "virtual:icon-bundle";

/**
 * Registers the icons bundled at build time (see iconBundlePlugin.mjs), so @iconify/react
 * renders them immediately instead of downloading them. An icon missing from the bundle
 * (a name built at runtime) still falls back to the Iconify API.
 */
export function registerBundledIcons(): number {
  let registered = 0;
  for (const set of iconSets) {
    if (addCollection(set)) registered += Object.keys(set.icons).length;
  }
  return registered;
}
