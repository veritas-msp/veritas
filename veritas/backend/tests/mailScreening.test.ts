import { describe, expect, it } from "vitest";
import {
  detectAutomatedMail,
  emailDomain,
  isAutoReplySubject,
  loopSubjectKey,
  normalizeSenderValue,
  senderRuleMatches,
} from "../services/mail/mailScreening.js";

describe("sender rules match exactly, never by substring", () => {
  const domainRule = { matchType: "domain", value: "spam.fr" };

  it("matches the domain and its subdomains", () => {
    expect(senderRuleMatches(domainRule, "a@spam.fr")).toBe(true);
    expect(senderRuleMatches(domainRule, "A@Mail.Spam.FR")).toBe(true);
  });

  it("does not match a look-alike domain", () => {
    expect(senderRuleMatches(domainRule, "a@notspam.fr")).toBe(false);
    expect(senderRuleMatches(domainRule, "a@spam.fr.example.com")).toBe(false);
  });

  it("matches one address only", () => {
    const rule = { match_type: "email", value: "bob@client.fr" };
    expect(senderRuleMatches(rule, " Bob@Client.fr ")).toBe(true);
    expect(senderRuleMatches(rule, "alice@client.fr")).toBe(false);
  });

  it("normalizes what the admin types", () => {
    expect(normalizeSenderValue("@Spam.FR", "domain")).toBe("spam.fr");
    expect(normalizeSenderValue("bob@spam.fr", "domain")).toBe("spam.fr");
    expect(normalizeSenderValue(" Bob@Spam.fr ", "email")).toBe("bob@spam.fr");
    expect(normalizeSenderValue("not an address", "email")).toBe("");
    expect(emailDomain("x@Example.com")).toBe("example.com");
  });
});

describe("automated mail is recognised from its headers (RFC 3834)", () => {
  it("auto-replies", () => {
    expect(detectAutomatedMail({ "auto-submitted": "auto-replied" }, "a@b.fr")?.reason).toBe(
      "auto_reply",
    );
    expect(detectAutomatedMail({ "x-autoreply": "yes" }, "a@b.fr")?.reason).toBe("auto_reply");
    expect(detectAutomatedMail({ "auto-submitted": "no" }, "a@b.fr")).toBeNull();
  });

  it("bounces and read receipts", () => {
    const headers = {
      "content-type": 'multipart/report; report-type="delivery-status"; boundary=x',
    };
    expect(detectAutomatedMail(headers, "a@b.fr")?.reason).toBe("bounce");
    expect(detectAutomatedMail({}, "MAILER-DAEMON@b.fr")?.reason).toBe("bounce");
  });

  it("no-reply senders and mailing lists", () => {
    expect(detectAutomatedMail({}, "no-reply@b.fr")?.reason).toBe("system_sender");
    expect(detectAutomatedMail({}, "ne-pas-repondre@b.fr")?.reason).toBe("system_sender");
    expect(
      detectAutomatedMail({ "list-unsubscribe": "<mailto:u@b.fr>" }, "news@b.fr")?.reason,
    ).toBe("bulk");
    expect(detectAutomatedMail({ precedence: "bulk" }, "news@b.fr")?.reason).toBe("bulk");
  });

  it("a person's email passes, and each check can be turned off", () => {
    expect(detectAutomatedMail({ subject: "Imprimante en panne" }, "jean@client.fr")).toBeNull();
    expect(
      detectAutomatedMail({ "list-id": "<x.b.fr>" }, "news@b.fr", { screenBulkMail: false }),
    ).toBeNull();
    expect(
      detectAutomatedMail({ "auto-submitted": "auto-replied" }, "a@b.fr", {
        screenAutoReplies: false,
      }),
    ).toBeNull();
  });
});

describe("acknowledgements without RFC 3834 headers are recognised by their subject", () => {
  it.each([
    "Réponse automatique : Imprimante en panne",
    "Automatic reply: Printer",
    "Absent du bureau",
    "Accusé de réception de votre demande",
    "Votre demande a bien été créée",
    "Merci, votre ticket est bien enregistré",
    "[Prestataire] Votre ticket n°4567 a été créé",
    "Ticket #4567 has been created",
    "We have received your request",
  ])("%s", (subject) => {
    expect(isAutoReplySubject(subject)).toBe(true);
    expect(detectAutomatedMail({}, "support@prestataire.example.com", {}, subject)?.reason).toBe(
      "auto_reply",
    );
  });

  it.each([
    "Imprimante en panne",
    "Re: Ticket #12 — imprimante",
    "Ma demande de création de compte",
    "Le ticket créé hier ne fonctionne pas",
  ])("a client's subject passes: %s", (subject) => {
    expect(isAutoReplySubject(subject)).toBe(false);
  });

  it("the loop key ignores numbers and reply prefixes", () => {
    expect(loopSubjectKey("RE: Votre ticket #4567 est créé")).toBe(
      loopSubjectKey("Votre ticket #4568 est créé"),
    );
  });
});
