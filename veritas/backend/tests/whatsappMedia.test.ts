import { describe, expect, it } from "vitest";
import { extractInboundMedia, planOutboundMedia } from "../services/mail/whatsappService.js";

const MB = 1024 * 1024;

describe("an agent's attachments go out on WhatsApp in a form WhatsApp accepts", () => {
  it("small photos, videos and voice notes go natively", () => {
    expect(planOutboundMedia({ mimeType: "image/png", fileName: "a.png", size: MB })).toEqual({
      kind: "image",
    });
    expect(planOutboundMedia({ mimeType: "video/mp4", fileName: "a.mp4", size: 10 * MB })).toEqual({
      kind: "video",
    });
    expect(planOutboundMedia({ mimeType: "audio/ogg", fileName: "a.ogg", size: MB })).toEqual({
      kind: "audio",
    });
  });

  it("a photo over 5 MB goes as a document instead of failing", () => {
    expect(planOutboundMedia({ mimeType: "image/jpeg", fileName: "a.jpg", size: 8 * MB })).toEqual({
      kind: "document",
    });
  });

  it("office files and PDF go as documents", () => {
    expect(
      planOutboundMedia({ mimeType: "application/pdf", fileName: "a.pdf", size: MB }).kind,
    ).toBe("document");
  });

  it("what WhatsApp refuses is skipped with a reason", () => {
    expect(
      planOutboundMedia({ mimeType: "video/mp4", fileName: "a.mp4", size: 30 * MB }).skip,
    ).toMatch(/16 Mo/);
    expect(
      planOutboundMedia({ mimeType: "application/zip", fileName: "a.zip", size: MB }).skip,
    ).toMatch(/\.zip/);
  });
});

describe("what a client sends on WhatsApp is kept on the ticket", () => {
  it("stickers come in as images", () => {
    expect(extractInboundMedia({ type: "sticker", sticker: { id: "1" } })).toMatchObject({
      type: "image",
      mimeType: "image/webp",
    });
  });

  it("videos, voice notes and documents keep their kind", () => {
    expect(extractInboundMedia({ type: "video", video: { id: "1" } })?.type).toBe("video");
    expect(extractInboundMedia({ type: "audio", audio: { id: "1" } })?.type).toBe("audio");
    expect(
      extractInboundMedia({ type: "document", document: { id: "1", filename: "devis.pdf" } }),
    ).toMatchObject({ type: "document", filename: "devis.pdf" });
  });
});
