import type { IconifyJSON } from "@iconify/react";
import type { Plugin } from "vite";

export const LEGACY_ICONS: Record<string, string>;
export function buildIconBundle(srcDir: string): {
  sets: IconifyJSON[];
  missing: string[];
  count: number;
};
export default function iconBundlePlugin(): Plugin;
