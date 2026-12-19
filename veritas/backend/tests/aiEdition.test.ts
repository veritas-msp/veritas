import { afterEach, describe, expect, it, vi } from "vitest";

// The edition comes from the license: Community unless a test switches to Pro.
const license = vi.hoisted(() => ({ pro: false }));
vi.mock("../utils/platform/proLicense.js", () => ({
  ensureFreshLicense: async () => {},
  isLicenseCacheValid: () => license.pro,
  getLicensedMspAgentLimit: () => null,
  getLicensePublicSummary: () => ({ license: null }),
}));

// A configured AI, so only the edition can refuse it.
const getAiConfig = vi.hoisted(() => vi.fn());
vi.mock("../utils/ai/aiSettings.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/ai/aiSettings.js")>()),
  getAiConfig,
}));
vi.mock("../services/ai/aiUsageService.js", () => ({
  assertAiQuotaAvailable: async () => {},
  recordAiUsage: async () => {},
}));

const { enrichAlertRunbook, suggestTicketReply, testAiConnection } =
  await import("../services/ai/llmClient.js");

afterEach(() => {
  license.pro = false;
  getAiConfig.mockReset();
});

describe("AI by edition", () => {
  it("refuses every AI call in Community, before reading the AI settings", async () => {
    await expect(
      suggestTicketReply({ title: "Printer down", description: "" }),
    ).rejects.toMatchObject({
      code: "PRO_FEATURE_REQUIRED",
    });
    await expect(
      testAiConnection({ provider: "openai", apiKey: "k", model: "m" }),
    ).rejects.toMatchObject({ code: "PRO_FEATURE_REQUIRED" });
    expect(getAiConfig).not.toHaveBeenCalled();
  });

  it("skips the background enrichment of monitoring alerts in Community", async () => {
    await expect(enrichAlertRunbook({ criterionKey: "cpu" })).resolves.toBeNull();
    expect(getAiConfig).not.toHaveBeenCalled();
  });

  it("reads the AI settings in Pro", async () => {
    license.pro = true;
    getAiConfig.mockResolvedValue({ configured: false, features: {} });
    await expect(
      suggestTicketReply({ title: "Printer down", description: "" }),
    ).rejects.toMatchObject({
      code: "AI_NOT_CONFIGURED",
    });
    await expect(enrichAlertRunbook({ criterionKey: "cpu" })).resolves.toBeNull();
    expect(getAiConfig).toHaveBeenCalledTimes(2);
  });
});
