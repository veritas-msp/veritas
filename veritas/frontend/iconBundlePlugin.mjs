/**
 * Vite plugin: bundles the icons the app uses, instead of letting @iconify/react download
 * them from api.iconify.design at runtime (which fails without internet access and sends
 * every user's browser to a third-party service).
 *
 * `import iconSets from "virtual:icon-bundle"` returns the subset of each icon set whose
 * names appear in the sources ("mdi:account", 'simple-icons:ovh'…). Sets come from the
 * @iconify-json/* dev dependencies; a name that cannot be found is reported at build time.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { getIcons } from "@iconify/utils";

const VIRTUAL_ID = "virtual:icon-bundle";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const ICON_NAME = /["'`]([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)["'`]/g;
const SOURCE_FILE = /\.(js|jsx|ts|tsx)$/;

const require = createRequire(import.meta.url);

/**
 * Names that do not exist (or no longer exist) in their icon set, mapped to a replacement.
 * The sources use the replacements; the old names are still bundled, drawn with their
 * replacement, because they can be stored in the database (icons chosen by users).
 */
export const LEGACY_ICONS = {
  "mdi:rack": "mdi:server",
  "mdi:vlan": "mdi:lan",
  "mdi:sip": "mdi:phone-voip",
  "mdi:conveyor-belt": "mdi:factory",
  "mdi:bell-edit-outline": "mdi:bell-cog-outline",
  "mdi:sharepoint": "mdi:microsoft-sharepoint",
  "mdi:office-building-alert-outline": "mdi:office-building-outline",
  "mdi:backup-off": "mdi:database-off-outline",
  "mdi:monitor-check": "mdi:monitor-eye",
  "mdi:license-outline": "mdi:license",
  "mdi:desktop-off": "mdi:monitor-off",
  "mdi:mall": "mdi:store-outline",
  "mdi:court-house": "mdi:gavel",
  "mdi:mining": "mdi:pickaxe",
  "mdi:drum": "mdi:barrel",
  "mdi:confetti": "mdi:party-popper",
  "mdi:magazine": "mdi:book-open-page-variant-outline",
  "mdi:cloud-download-off-outline": "mdi:cloud-off-outline",
  "mdi:harddisk-multiple": "mdi:harddisk",
  "mdi:email-filter-outline": "mdi:email-search-outline",
  "mdi:shield-virus-outline": "mdi:shield-bug-outline",
  "mdi:ticket-search-outline": "mdi:ticket-outline",
  "mdi:ticket-plus-outline": "mdi:ticket-outline",
  "mdi:folder-filter-outline": "mdi:folder-search-outline",
  "mdi:newspaper-remove-outline": "mdi:newspaper-remove",
  "mdi:star-multiple-outline": "mdi:star-box-multiple-outline",
  "simple-icons:acronis": "mdi:backup-restore",
  "simple-icons:peplink": "mdi:router-network",
  "logos:almalinux": "simple-icons:almalinux",
  "logos:freebsd-icon": "logos:freebsd",
  "logos:proxmox": "simple-icons:proxmox",
};

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : walk(full);
    return SOURCE_FILE.test(entry.name) ? [full] : [];
  });
}

function loadIconSet(prefix) {
  try {
    return require(`@iconify-json/${prefix}/icons.json`);
  } catch {
    return null;
  }
}

/** Icon names used in the sources, grouped by icon set. */
export function collectIconNames(srcDir) {
  const byPrefix = new Map();
  for (const file of walk(srcDir)) {
    const source = fs.readFileSync(file, "utf8");
    for (const [, prefix, name] of source.matchAll(ICON_NAME)) {
      if (!byPrefix.has(prefix)) byPrefix.set(prefix, new Set());
      byPrefix.get(prefix).add(name);
    }
  }
  return byPrefix;
}

export function buildIconBundle(srcDir) {
  const sets = [];
  const missing = [];
  let count = 0;
  for (const [prefix, names] of collectIconNames(srcDir)) {
    const iconSet = loadIconSet(prefix);
    // "fr:FR"-like strings are not icons: ignore prefixes without an installed icon set.
    if (!iconSet) continue;
    const subset = getIcons(iconSet, [...names], false);
    if (!subset) continue;
    for (const name of names) {
      if (!subset.icons[name] && !subset.aliases?.[name]) missing.push(`${prefix}:${name}`);
    }
    count += Object.keys(subset.icons).length + Object.keys(subset.aliases || {}).length;
    sets.push(subset);
  }
  // Old names: copy the replacement's drawing under the old name, in the old set.
  for (const [oldName, newName] of Object.entries(LEGACY_ICONS)) {
    const [oldPrefix, oldIcon] = oldName.split(":");
    const [newPrefix, newIcon] = newName.split(":");
    const source = loadIconSet(newPrefix);
    const data = source && getIcons(source, [newIcon], false);
    const icon =
      data?.icons[newIcon] ||
      (data?.aliases?.[newIcon] && data.icons[data.aliases[newIcon].parent]);
    if (!icon) continue;
    let target = sets.find((set) => set.prefix === oldPrefix);
    if (!target) {
      target = { prefix: oldPrefix, icons: {} };
      sets.push(target);
    }
    target.icons[oldIcon] = {
      width: data.width,
      height: data.height,
      ...icon,
    };
    count += 1;
  }
  return { sets, missing: missing.filter((name) => !LEGACY_ICONS[name]), count };
}

export default function iconBundlePlugin() {
  let srcDir;
  let isBuild = false;
  return {
    name: "veritas:icon-bundle",
    configResolved(config) {
      srcDir = path.join(config.root, "src");
      isBuild = config.command === "build";
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const { sets, missing, count } = buildIconBundle(srcDir);
      if (isBuild) {
        this.info(`${count} icons bundled from ${sets.length} icon sets.`);
        // Probably a typo, or a string that only looks like an icon name.
        if (missing.length) this.warn(`Icons not found in their set: ${missing.join(", ")}`);
      }
      return `export default ${JSON.stringify(sets)};`;
    },
  };
}
