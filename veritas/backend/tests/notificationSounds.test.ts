import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { decodeUploadName, normalizeSoundsConfig, publicSoundsConfig, soundExtension } =
  await import("../services/notifications/notificationSoundsService.js");

const ID = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
const sound = { id: ID, name: "Sirène", fileName: "siren.mp3", storedName: "1_ab.mp3" };

describe("notification sounds", () => {
  it("defaults: built-in sound for new alerts, silence for resolved ones", () => {
    expect(normalizeSoundsConfig(null)).toEqual({
      animation: "fade",
      sounds: [],
      usages: {
        supervision_new_critical: "builtin",
        supervision_new_warning: "builtin",
        supervision_resolved: "none",
        // Arrivée d'une notification dans la cloche (si l'agent a choisi le son).
        notification_center: "builtin:Marimba",
      },
      volume: 80,
      resolvedNotice: {
        enabled: true,
        severity: "all",
        position: "bottom-right",
        durationSeconds: 8,
        animation: "slide",
      },
    });
  });

  it("keeps the « Alerte résolue » notice settings within what the centre can show", () => {
    const config = normalizeSoundsConfig({
      resolvedNotice: {
        enabled: false,
        severity: "critical",
        position: "center",
        durationSeconds: 999,
        animation: "shake",
      },
    });
    expect(config.resolvedNotice).toEqual({
      enabled: false,
      severity: "critical",
      position: "bottom-right",
      durationSeconds: 30,
      animation: "slide",
    });
    expect(
      normalizeSoundsConfig({ resolvedNotice: { durationSeconds: 1 } }).resolvedNotice,
    ).toMatchObject({ enabled: true, durationSeconds: 3 });
    expect(publicSoundsConfig(config).resolvedNotice).toEqual(config.resolvedNotice);
  });

  it("keeps a usage only if it points to a sound that exists", () => {
    const config = normalizeSoundsConfig({
      sounds: [sound],
      usages: {
        supervision_new_critical: ID,
        supervision_new_warning: "deleted-sound",
        supervision_resolved: "builtin",
        unknown_usage: ID,
      },
      volume: 140,
    });
    expect(config.usages).toEqual({
      supervision_new_critical: ID,
      supervision_new_warning: "builtin",
      supervision_resolved: "builtin",
      notification_center: "builtin:Marimba",
    });
    expect(config.volume).toBe(100);
  });

  it("drops entries whose stored file name could escape the folder", () => {
    const config = normalizeSoundsConfig({
      sounds: [sound, { id: "x", name: "bad", storedName: "../../server.js" }],
    });
    expect(config.sounds.map((s: { id: string }) => s.id)).toEqual([ID]);
  });

  it("accepts audio extensions only, whatever the browser says", () => {
    expect(soundExtension("Alerte.MP3")).toBe(".mp3");
    expect(soundExtension("bip.wav")).toBe(".wav");
    expect(soundExtension("script.js")).toBeNull();
    expect(soundExtension("noext")).toBeNull();
  });

  it("repairs UTF-8 file names that multer read as latin-1", () => {
    expect(decodeUploadName("SirÃ¨ne critique.wav")).toBe("Sirène critique.wav");
    expect(decodeUploadName("plain.wav")).toBe("plain.wav");
    // Already a real latin-1 character that is not broken UTF-8: kept as is.
    expect(decodeUploadName("café.wav")).toBe("café.wav");
  });

  it("exposes a playable URL and never the stored file name", () => {
    const out = publicSoundsConfig(normalizeSoundsConfig({ sounds: [sound] }));
    expect(out.sounds[0]?.url).toBe(`/api/notification-sounds/${ID}/file`);
    expect(out.sounds[0]).not.toHaveProperty("storedName");
  });
});
