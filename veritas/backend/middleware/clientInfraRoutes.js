import { requirePro } from "./edition.js";
const INFRA_ROOT_PATHS = new Set(["/equipment-counts"]);
// The company journal (/:id/logs) is not here: it is part of the Community company record,
// like the contact and provider journals.
const INFRA_CLIENT_SUBPATHS = new Set([
  "modules",
  "antivirus",
  "antispam",
  "custom-equipment",
  // Microsoft 365 snapshots of the company (integration sold with Veritas Pro).
  "o365",
]);
const COMMUNITY_INFRA_CLIENT_SUBPATHS = new Set([
  "ssl-certificates",
  "licences",
  "custom-equipment-map",
]);
function isClientInfraApiPath(pathname) {
  // Express matches routes whatever the case (/42/Modules reaches /:id/modules): compare in lower case.
  const path = String(pathname || "")
    .split("?")[0]
    .toLowerCase();
  if (INFRA_ROOT_PATHS.has(path)) return true;
  const segments = path.split("/").filter(Boolean);
  if (segments.length < 2) return false;
  const sub = segments[1];
  if (COMMUNITY_INFRA_CLIENT_SUBPATHS.has(sub)) return false;
  if (INFRA_CLIENT_SUBPATHS.has(sub)) return true;
  if (sub === "antispam" && segments.length >= 3) return true;
  return false;
}
export function requireProForClientInfra(req, res, next) {
  if (!isClientInfraApiPath(req.path)) return next();
  return requirePro(req, res, next);
}
