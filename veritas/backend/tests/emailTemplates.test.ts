import { describe, expect, it } from "vitest";
import {
  getSystemNotificationCatalogPayload,
  normalizeSystemNotifications,
  renderSystemTemplate,
} from "../services/notifications/systemNotificationCatalog.js";
import { veritasTemplate } from "../routes/utils/mailer.js";
import {
  normalizeEmailAppearance,
  resolveEmailAppearance,
  sanitizeEmailHtmlFragment,
} from "../utils/mail/emailAppearance.js";

describe("e-mail templates", () => {
  it("escapes inserted values in e-mail bodies, but keeps {{{raw}}} HTML", () => {
    const html = renderSystemTemplate(
      "<p>{{ticket.title}}</p>{{{reply.content}}}",
      { ticket: { title: "<img src=x onerror=alert(1)>" }, reply: { content: "<b>ok</b>" } },
      { escapeHtml: true },
    );
    expect(html).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p><b>ok</b>");
  });

  it("keeps conditional blocks", () => {
    expect(renderSystemTemplate("Bonjour{{#u.name}} {{u.name}}{{/u.name}},", { u: {} })).toBe(
      "Bonjour,",
    );
    expect(
      renderSystemTemplate("Bonjour{{#u.name}} {{u.name}}{{/u.name}},", { u: { name: "Lu" } }),
    ).toBe("Bonjour Lu,");
  });

  it("never turns off an essential e-mail (password reset, invitations)", () => {
    const all = normalizeSystemNotifications({
      "auth.password_reset": { enabled: false, emailEnabled: false },
      "auth.portal_invite": { enabled: false, emailEnabled: false },
      "tickets.created": { enabled: false },
    });
    expect(all["auth.password_reset"]?.enabled).toBe(true);
    expect(all["auth.password_reset"]?.emailEnabled).toBe(true);
    expect(all["auth.portal_invite"]?.emailEnabled).toBe(true);
    expect(all["tickets.created"]?.enabled).toBe(false);
  });

  it("exposes one catalog with every template grouped by theme", () => {
    const { groups, items } = getSystemNotificationCatalogPayload();
    const keys = items.map((item) => item.key);
    for (const key of [
      "auth.agent_invite",
      "subscriptions.ticket_activity",
      "tickets.reply_requester",
      "reports.kpi",
    ]) {
      expect(keys).toContain(key);
    }
    items.forEach((item) => expect(groups).toContain(item.group));
  });
});

describe("e-mail appearance", () => {
  it("applies brand name, colours, signature and footer to the layout", () => {
    const appearance = resolveEmailAppearance({
      stored: normalizeEmailAppearance({
        email_brand_name: "Mon MSP",
        email_header_color: "#112233",
        email_accent_color: "#AABBCC",
        email_signature_html: "<p>L'équipe support</p>",
      }),
      organizationName: "Veritas",
      locale: "fr",
    });
    const html = veritasTemplate({ title: "Titre", content: "<p>Corps</p>", appearance });
    expect(html).toContain("Mon MSP");
    expect(html).toContain("#112233");
    expect(html).toContain("#aabbcc");
    expect(html).toContain("L'équipe support");
    expect(html).toContain("envoyé automatiquement par Mon MSP");
    expect(html).not.toContain("Please do not reply");
  });

  it("rejects bad colours and non-http logos, and strips scripts from the signature", () => {
    const stored = normalizeEmailAppearance({
      email_header_color: "red",
      email_logo_url: "javascript:alert(1)",
    });
    expect(stored.email_header_color).toBe("#162641");
    expect(stored.email_logo_url).toBe("");
    expect(sanitizeEmailHtmlFragment('<p onclick="x()">Hi</p><script>alert(1)</script>')).toBe(
      "<p>Hi</p>",
    );
  });
});
