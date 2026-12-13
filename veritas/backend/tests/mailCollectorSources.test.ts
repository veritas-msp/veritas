import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
vi.mock("node-fetch", () => ({ default: (...args: unknown[]) => fetchMock(...args) }));

const {
  buildRawEmailFromFields,
  collectorConfigProblem,
  fetchApiCollectorMessages,
  inboundRequestToRawEmails,
  normalizeCollectorSourceFields,
  webhookPayloadToFields,
} = await import("../services/mail/mailCollectorSources.js");
const { buildEnvelopeFromRfc822, extractEmailContentFromRfc822 } =
  await import("../services/mail/mailCollectorMime.js");

function jsonResponse(data: unknown, status = 200) {
  return { ok: status < 400, status, text: async () => JSON.stringify(data) };
}
function textResponse(text: string) {
  return { ok: true, status: 200, text: async () => text };
}

describe("a webhook post becomes an email the collector can handle", () => {
  it("keeps the sender, subject, body and attachments", async () => {
    const fields = webhookPayloadToFields({
      email: "client@example.com",
      name: "Camille Durand",
      title: "Imprimante en panne",
      description: "Elle n'imprime plus.",
      fields: { site: "Lyon" },
      externalId: "form-42",
      attachments: [
        { filename: "photo.txt", contentType: "text/plain", contentBase64: "Ym9uam91cg==" },
      ],
    });
    const raw = await buildRawEmailFromFields(fields, { domain: "webhook.veritas" });
    const envelope = buildEnvelopeFromRfc822(raw);
    expect(envelope.from[0]).toEqual({ name: "Camille Durand", address: "client@example.com" });
    expect(envelope.subject).toBe("Imprimante en panne");
    expect(envelope.messageId).toBe("<form-42@webhook.veritas>");
    const content = extractEmailContentFromRfc822(raw);
    expect(content.text).toContain("Elle n'imprime plus.");
    expect(content.text).toContain("site : Lyon");
    expect(content.attachments.map((file: { filename: string }) => file.filename)).toContain(
      "photo.txt",
    );
  });

  it("threads a follow-up and names the ticket", async () => {
    const fields = webhookPayloadToFields({
      email: "client@example.com",
      title: "Imprimante en panne",
      message: "Toujours pas.",
      threadId: "form-42",
      ticketNumber: 1234,
    });
    const envelope = buildEnvelopeFromRfc822(await buildRawEmailFromFields(fields));
    expect(envelope.subject).toBe("Re: Imprimante en panne [Ticket #1234]");
    expect(envelope.inReplyTo).toBe("<form-42@webhook.veritas>");
  });
});

describe("pushed emails from providers", () => {
  it("takes raw MIME as is", () => {
    const raw = Buffer.from("From: a@example.com\r\nSubject: Hi\r\n\r\nBody");
    expect(inboundRequestToRawEmails({ body: raw, contentType: "message/rfc822" })).toEqual([raw]);
  });

  it("reads Postmark JSON", async () => {
    const [raw] = inboundRequestToRawEmails({
      body: {
        FromFull: { Email: "client@example.com", Name: "Client" },
        To: "support@example.com",
        Subject: "Accès VPN",
        TextBody: "Je n'ai plus accès.",
        Headers: [{ Name: "In-Reply-To", Value: "<abc@msp.fr>" }],
        Attachments: [],
      },
    });
    const envelope = buildEnvelopeFromRfc822(await raw);
    expect(envelope.from[0]?.address).toBe("client@example.com");
    expect(envelope.subject).toBe("Accès VPN");
    expect(envelope.inReplyTo).toBe("<abc@msp.fr>");
  });

  it("reads Mailgun parsed fields with attachments", async () => {
    const [raw] = inboundRequestToRawEmails({
      body: {
        from: "Client <client@example.com>",
        subject: "Re: Ticket [Ticket #12]",
        "body-plain": "Merci",
        "In-Reply-To": "<x@msp.fr>",
      },
      files: [
        {
          fieldname: "attachment-1",
          originalname: "log.txt",
          mimetype: "text/plain",
          buffer: Buffer.from("log"),
        },
      ],
    });
    const source = await raw;
    const envelope = buildEnvelopeFromRfc822(source);
    expect(envelope.from[0]).toEqual({ name: "Client", address: "client@example.com" });
    expect(envelope.inReplyTo).toBe("<x@msp.fr>");
    expect(extractEmailContentFromRfc822(source).attachments[0]?.filename).toBe("log.txt");
  });

  it("reads SendGrid's raw email field", () => {
    const raw = "From: a@example.com\nSubject: Hi\n\nBody";
    const [source] = inboundRequestToRawEmails({ body: { email: raw } });
    expect(String(source)).toBe(raw);
  });
});

describe("collector settings", () => {
  it("says what is missing", () => {
    const m365 = normalizeCollectorSourceFields({ type: "microsoft365", tenantId: "t" });
    expect(collectorConfigProblem({ ...m365, clientId: "c" })).toMatch(/Secret client/);
    const gmail = normalizeCollectorSourceFields({ type: "gmail", mailbox: "s@example.com" });
    expect(collectorConfigProblem(gmail)).toMatch(/compte de service/);
    expect(normalizeCollectorSourceFields({ type: "nope" }).type).toBe("imap");
  });
});

describe("Microsoft 365 mailbox", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("reads unread emails oldest first, as raw MIME", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/oauth2/v2.0/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 });
      }
      if (url.includes("/mailFolders/inbox/messages")) {
        expect(decodeURIComponent(url)).toContain("isRead eq false");
        return jsonResponse({
          value: [
            { id: "B", receivedDateTime: "2026-01-02T00:00:00Z" },
            { id: "A", receivedDateTime: "2026-01-01T00:00:00Z" },
          ],
        });
      }
      const id = url.match(/messages\/(\w+)\/\$value/)?.[1];
      return textResponse(`From: c@example.com\r\nSubject: ${id}\r\n\r\nx`);
    });
    const collector = {
      ...normalizeCollectorSourceFields({
        type: "microsoft365",
        tenantId: "tenant",
        clientId: "client",
        clientSecret: "secret",
        mailbox: "support@example.com",
      }),
      inboxFolder: "INBOX",
      unreadOnly: true,
    };
    const { messages, mailbox } = await fetchApiCollectorMessages(collector);
    expect(messages.map((m: { uid: string }) => m.uid)).toEqual(["A", "B"]);
    expect(buildEnvelopeFromRfc822(messages[0]!.source).subject).toBe("A");

    await mailbox.messageFlagsAdd("A", ["\\Seen"]);
    const patch = fetchMock.mock.calls.at(-1)!;
    expect(patch[0]).toContain("/users/support%40example.com/messages/A");
    expect(patch[1].method).toBe("PATCH");
    expect(JSON.parse(patch[1].body)).toEqual({ isRead: true });
  });
});
