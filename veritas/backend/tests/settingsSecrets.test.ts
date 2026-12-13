import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));

const {
  SECRET_SETTING_MASK,
  isSecretSettingKey,
  isWritableSettingKey,
  maskSettingValue,
  resolveSettingWrite,
  unmaskSecretValue,
} = await import("../utils/auth/settingsSecrets.js");
const { restoreMaskedSecrets } = await import("../utils/platform/settingsHelper.js");

describe("settings secrets", () => {
  beforeEach(() => query.mockReset());

  it("detects secret keys by name", () => {
    for (const key of [
      "SMTP_PASS",
      "db_password",
      "CHECKMK_PASSWORD",
      "AI_API_KEY",
      "UNIFI_SITE_MANAGER_API_KEY",
      "WHATSAPP_ACCESS_TOKEN",
      "WHATSAPP_APP_SECRET",
      "OVH_APPLICATION_SECRET",
      "OVH_CONSUMER_KEY",
      "GITHUB_TOKEN",
      "PARTNER_CENTER_SECRET_ID",
      "TEAMS_WEBHOOK_URL",
    ]) {
      expect(isSecretSettingKey(key), key).toBe(true);
    }
    for (const key of [
      "SMTP_HOST",
      "SMTP_USER",
      "AI_MODEL",
      "CHECKMK_API_URL",
      "OVH_APPLICATION_KEY",
    ]) {
      expect(isSecretSettingKey(key), key).toBe(false);
    }
  });

  it("masks configured secrets and leaves other values untouched", () => {
    expect(maskSettingValue("SMTP_PASS", "hunter2")).toBe(SECRET_SETTING_MASK);
    expect(maskSettingValue("SMTP_PASS", "")).toBe("");
    expect(maskSettingValue("SMTP_PASS", null)).toBe("");
    expect(maskSettingValue("SMTP_HOST", "smtp.example.com")).toBe("smtp.example.com");
  });

  it("keeps the stored secret when the mask or an empty value is posted", () => {
    expect(resolveSettingWrite("SMTP_PASS", SECRET_SETTING_MASK)).toEqual({ keep: true });
    expect(resolveSettingWrite("SMTP_PASS", "")).toEqual({ keep: true });
    expect(resolveSettingWrite("SMTP_PASS", undefined)).toEqual({ keep: true });
    expect(resolveSettingWrite("SMTP_PASS", "•••")).toEqual({ keep: true });
    expect(resolveSettingWrite("SMTP_PASS", "new-pass")).toEqual({
      keep: false,
      value: "new-pass",
    });
    // Typed after the mask without clearing it first.
    expect(resolveSettingWrite("SMTP_PASS", `${SECRET_SETTING_MASK}new`)).toEqual({
      keep: false,
      value: "new",
    });
    // Non-secret keys are written as-is, empty included.
    expect(resolveSettingWrite("SMTP_HOST", "")).toEqual({ keep: false, value: "" });
  });

  it("restricts writes to known admin keys", () => {
    expect(isWritableSettingKey("SMTP_PASS")).toBe(true);
    expect(isWritableSettingKey("AI_FEATURE_SUGGEST_REPLY")).toBe(true);
    expect(isWritableSettingKey("INTEGRATION_AZURE_ENABLED")).toBe(true);
    expect(isWritableSettingKey("MAINTENANCE_MODE")).toBe(false);
    expect(isWritableSettingKey("db_password")).toBe(false);
    expect(isWritableSettingKey("GITHUB_REPO_BACK")).toBe(false);
    expect(isWritableSettingKey(undefined)).toBe(false);
  });

  it("unmasks submitted values against the stored secret", () => {
    expect(unmaskSecretValue(SECRET_SETTING_MASK, "stored")).toBe("stored");
    expect(unmaskSecretValue("typed", "stored")).toBe("typed");
    expect(unmaskSecretValue("", "stored")).toBe("");
  });

  it("restores masked secrets in test-connection bodies from the store", async () => {
    query.mockResolvedValueOnce({
      rows: [{ key: "UNIFI_API_KEY", value: "legacy-key" }],
    });
    const body: Record<string, unknown> = { apiKey: SECRET_SETTING_MASK, apiUrl: "https://x" };
    await restoreMaskedSecrets(body, { apiKey: ["UNIFI_SITE_MANAGER_API_KEY", "UNIFI_API_KEY"] });
    expect(body).toEqual({ apiKey: "legacy-key", apiUrl: "https://x" });
  });

  it("does not hit the store when no masked value is present", async () => {
    const body = { apiKey: "typed" };
    await restoreMaskedSecrets(body, { apiKey: "AI_API_KEY" });
    expect(body.apiKey).toBe("typed");
    expect(query).not.toHaveBeenCalled();
  });
});
