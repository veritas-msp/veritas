import { describe, expect, it } from "vitest";
import * as front from "../auth/permissionKeys";
import * as back from "../../../../backend/config/permissionCatalog.js";

describe("miroir frontend des alias de droits", () => {
  it("LEGACY_PERMISSION_MAP est identique au backend", () => {
    expect(front.LEGACY_PERMISSION_MAP).toEqual(back.LEGACY_PERMISSION_MAP);
  });

  it("LEGACY_KEY_EXPANSION est identique au backend", () => {
    expect(front.LEGACY_KEY_EXPANSION).toEqual(back.LEGACY_KEY_EXPANSION);
  });

  it("résout les mêmes clés que le backend", () => {
    const keys = [
      ...back.ALL_PERMISSION_KEYS,
      ...Object.keys(back.LEGACY_PERMISSION_MAP),
      ...Object.keys(back.LEGACY_KEY_EXPANSION),
    ];
    for (const key of keys) {
      expect([...front.resolvePermissionCheckKeys(key)].sort(), key).toEqual(
        [...back.resolvePermissionCheckKeys(key)].sort(),
      );
    }
  });
});

describe("setHasPermission", () => {
  it("accepte une clé accordée", () => {
    expect(front.setHasPermission(new Set(["tickets.view"]), "tickets.view")).toBe(true);
  });

  it("refuse une clé absente", () => {
    expect(front.setHasPermission(new Set(["tickets.view"]), "tickets.create")).toBe(false);
  });

  it("accepte une ancienne clé via ses équivalents", () => {
    expect(front.setHasPermission(new Set(["tickets_detail.delete"]), "tickets.delete")).toBe(true);
  });
});
