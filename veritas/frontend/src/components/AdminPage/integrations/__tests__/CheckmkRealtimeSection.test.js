import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const WEBHOOK_URL = "https://veritas.example.fr/api/checkmk/webhook";
const settings = vi.hoisted(() => ({ current: null }));

vi.mock("../../../../api/supervision/checkmkAssistant", () => ({
  checkmkWebhookUrl: () => "https://veritas.example.fr/api/checkmk/webhook",
  fetchCheckmkWebhookSettings: vi.fn(() => Promise.resolve(settings.current)),
  rotateCheckmkWebhookSecret: vi.fn(),
  saveCheckmkWebhookSettings: vi.fn(),
  testCheckmkWebhook: vi.fn(),
}));
vi.mock("../../../../utils/toast", () => ({ showError: vi.fn(), showSuccess: vi.fn() }));

const { default: CheckmkRealtimeSection } = await import("../CheckmkRealtimeSection");
const { CHECKMK_NOTIFY_SCRIPT, checkmkWebhookCurlTest, getCheckmkLot1Copy } =
  await import("../checkmkLot1I18n");

const copy = getCheckmkLot1Copy("fr");

afterEach(cleanup);

describe("CheckmkRealtimeSection", () => {
  it("webhook actif jamais appelé : le dit et déplie la mise en place", async () => {
    settings.current = {
      enabled: true,
      triggerSync: true,
      hasSecret: true,
      secretHint: "…VXHC",
      lastReceivedAt: null,
      last24h: 0,
      recent: [],
    };
    const { container } = render(<CheckmkRealtimeSection copy={copy} />);
    expect(await screen.findByText(copy.webhookTest.neverCalled)).toBeTruthy();
    const details = container.querySelector("details");
    await waitFor(() => expect(details.open).toBe(true));
    // Commande de test depuis le serveur Checkmk : URL réelle, secret à remplacer.
    expect(details.textContent).toContain(`curl -sS -m 10 -X POST "${WEBHOOK_URL}"`);
    expect(details.textContent).toContain("X-Veritas-Webhook-Secret: SECRET");
    expect(details.textContent).toContain(copy.checkFromCheckmk.replaceSecret);
  });

  it("Checkmk a déjà appelé : ni avertissement ni mise en place dépliée", async () => {
    settings.current = {
      enabled: true,
      triggerSync: true,
      hasSecret: true,
      secretHint: "…VXHC",
      lastReceivedAt: "2026-12-14T08:00:00Z",
      lastHost: "srv-01",
      lastStatus: "processed",
      last24h: 3,
      recent: [],
    };
    const { container } = render(<CheckmkRealtimeSection copy={copy} />);
    expect(await screen.findByText(/srv-01/)).toBeTruthy();
    expect(screen.queryByText(copy.webhookTest.neverCalled)).toBeNull();
    expect(container.querySelector("details").open).toBe(false);
  });
});

describe("script de notification Checkmk", () => {
  it("garde l'en-tête que Checkmk lit : interpréteur puis nom de la méthode", () => {
    const [shebang, title] = CHECKMK_NOTIFY_SCRIPT.split("\n");
    expect(shebang).toBe("#!/usr/bin/env python3");
    expect(title).toBe("# Veritas");
    expect(CHECKMK_NOTIFY_SCRIPT).toContain('"X-Veritas-Webhook-Secret": secret');
    expect(CHECKMK_NOTIFY_SCRIPT).toContain("json.dumps(body)");
  });

  it("commande de test : secret affiché si on vient de le générer", () => {
    expect(checkmkWebhookCurlTest(WEBHOOK_URL, "abc123")).toContain(
      "X-Veritas-Webhook-Secret: abc123",
    );
    expect(checkmkWebhookCurlTest(WEBHOOK_URL, null)).toContain("X-Veritas-Webhook-Secret: SECRET");
  });
});
