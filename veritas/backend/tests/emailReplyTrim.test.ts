import { describe, expect, it } from "vitest";
import {
  REPLY_ABOVE_MARKER,
  trimQuotedHtml,
  trimQuotedText,
} from "../services/mail/emailReplyTrim.js";

describe("a client's email reply keeps only what they wrote", () => {
  it("cuts at the Veritas marker", () => {
    const text = `Merci, c'est réparé.\n\n-- ${REPLY_ABOVE_MARKER} --\nTicket #12\nBonjour, ...`;
    expect(trimQuotedText(text)).toBe("Merci, c'est réparé.");
  });

  it("cuts a French Gmail quote", () => {
    const text =
      "Toujours en panne.\n\nLe lun. 3 juin 2024 à 10:00, Support <support@msp.fr> a écrit :\n> Avez-vous redémarré ?";
    expect(trimQuotedText(text)).toBe("Toujours en panne.");
  });

  it("cuts an English quote", () => {
    const text =
      "Still broken.\n\nOn Mon, Jun 3, 2024 at 10:00 AM Support <s@msp.com> wrote:\n> Hi";
    expect(trimQuotedText(text)).toBe("Still broken.");
  });

  it("cuts an Outlook header block", () => {
    const text =
      "Ok pour demain 14h.\n\nDe : Support <support@msp.fr>\nEnvoyé : lundi 3 juin 2024 10:00\nÀ : Jean\nObjet : RE: Imprimante";
    expect(trimQuotedText(text)).toBe("Ok pour demain 14h.");
  });

  it("drops trailing > quoted lines", () => {
    expect(trimQuotedText("Oui.\n\n> question ?\n> suite")).toBe("Oui.");
  });

  it("keeps the whole text when there is no quote", () => {
    expect(trimQuotedText("Bonjour,\nmon PC ne démarre plus.")).toBe(
      "Bonjour,\nmon PC ne démarre plus.",
    );
  });

  it("keeps the whole text rather than nothing", () => {
    const onlyQuote = "On Mon, Jun 3, 2024 Support <s@msp.com> wrote:\n> Hi";
    expect(trimQuotedText(onlyQuote)).toBe(onlyQuote);
  });

  it("cuts Gmail HTML quotes", () => {
    const html =
      '<div dir="ltr">C\'est bon</div><br><div class="gmail_quote"><div>Le lun. a écrit :</div><blockquote>old</blockquote></div>';
    expect(trimQuotedHtml(html)).toBe('<div dir="ltr">C\'est bon</div><br>');
  });

  it("cuts Outlook HTML quotes", () => {
    const html = '<p>Merci</p><div id="divRplyFwdMsg"><b>De :</b> Support</div><p>old</p>';
    expect(trimQuotedHtml(html)).toBe("<p>Merci</p>");
  });

  it("cuts at the Veritas marker in HTML", () => {
    const html = `<p>Réponse</p><p style="color:#999">-- ${REPLY_ABOVE_MARKER} --</p><p>old</p>`;
    expect(trimQuotedHtml(html)).toBe("<p>Réponse</p>");
  });

  it("keeps HTML that has no quote", () => {
    expect(trimQuotedHtml("<p>Bonjour</p>")).toBe("<p>Bonjour</p>");
  });
});
