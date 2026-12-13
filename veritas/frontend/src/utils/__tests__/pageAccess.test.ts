import { describe, expect, it } from "vitest";
import { PAGE_VIEW_PERMISSION, boundPageAccessByPermissions } from "../auth/pageAccess";

const allOn = Object.fromEntries(Object.keys(PAGE_VIEW_PERMISSION).map((k) => [k, true]));
const canOnly =
  (...keys: string[]) =>
  (key: string) =>
    keys.includes(key);

describe("boundPageAccessByPermissions", () => {
  it("cache les pages dont le profil n'a pas le droit de voir le module", () => {
    const access = boundPageAccessByPermissions(allOn, canOnly("tickets.view"));
    expect(access.Ticket).toBe(true);
    expect(access.Dashboard).toBe(false);
    expect(access.Contrat).toBe(false);
  });

  it("ouvre le centre de supervision avec le seul droit « voir la supervision »", () => {
    const access = boundPageAccessByPermissions(allOn, canOnly("supervision.view"));
    expect(access.Hardware).toBe(true);
    expect(boundPageAccessByPermissions(allOn, canOnly("infrastructure.view")).Hardware).toBe(true);
  });

  it("ne réaffiche jamais une page dont l'accès est coupé", () => {
    const access = boundPageAccessByPermissions({ ...allOn, Ticket: false }, () => true);
    expect(access.Ticket).toBe(false);
  });

  it("laisse intactes les pages sans droit de vue associé", () => {
    const access = boundPageAccessByPermissions({ Administration: true }, () => false);
    expect(access.Administration).toBe(true);
  });

  it("ne modifie pas l'objet reçu", () => {
    const input = { ...allOn };
    boundPageAccessByPermissions(input, () => false);
    expect(input).toEqual(allOn);
  });

  it("un profil sans aucun droit ne voit aucune page", () => {
    const access = boundPageAccessByPermissions(allOn, () => false);
    expect(Object.values(access).every((v) => v === false)).toBe(true);
  });
});
