import { bitdefenderAlertSource } from "./bitdefender.js";
import { hycuAlertSource } from "./hycu.js";
import { mailinblackAlertSource } from "./mailinblack.js";
import { ovhAlertSource } from "./ovh.js";
import { unifiAlertSource } from "./unifi.js";

/** Sources relues par `services/integrationAlertsPoller.js`, l'une après l'autre. */
export const INTEGRATION_ALERT_SOURCES = [
  unifiAlertSource,
  hycuAlertSource,
  bitdefenderAlertSource,
  mailinblackAlertSource,
  ovhAlertSource,
];
