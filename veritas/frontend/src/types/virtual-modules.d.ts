declare module "virtual:icon-bundle" {
  import type { IconifyJSON } from "@iconify/react";

  /** Subsets of the icon sets used by the app, built by iconBundlePlugin.mjs. */
  const iconSets: IconifyJSON[];
  export default iconSets;
}
