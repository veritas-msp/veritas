import { getAppRegionalSettings, formatAppDate, formatAppDateTime } from "./appRegionalSettings";
export function formatTableDate(value) {
  return formatAppDate(value, getAppRegionalSettings());
}
export function formatTableDateTime(value) {
  return formatAppDateTime(value, getAppRegionalSettings());
}
