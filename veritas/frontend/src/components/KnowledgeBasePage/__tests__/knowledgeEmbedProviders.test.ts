// @vitest-environment jsdom
/// <reference types="node" />
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EMBED_PROVIDERS,
  readEmbedInput,
  resolveEmbed,
  resolveLink,
  linkTitle,
} from "../knowledgeEmbedProviders";

const CSP_FILE = path.resolve(
  import.meta.dirname,
  "../../../../../backend/middleware/securityHeaders.js",
);

describe("intégrations du menu « + » de la base de connaissance", () => {
  it("lit un lien brut, sans schéma ou dans un code <iframe>", () => {
    expect(readEmbedInput("youtu.be/dQw4w9WgXcQ").url?.href).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(
      readEmbedInput(
        '<iframe width="560" src="https://www.google.com/maps/embed?pb=a&amp;b=1"></iframe>',
      ).url?.href,
    ).toBe("https://www.google.com/maps/embed?pb=a&b=1");
    expect(readEmbedInput("javascript:alert(1)").url).toBeNull();
  });

  it.each([
    [
      "youtube",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
      "https://www.youtube.com/embed/dQw4w9WgXcQ?start=90",
    ],
    ["youtube", "https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    [
      "youtube",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    ],
    [
      "vimeo",
      "https://vimeo.com/123456/abcdef12",
      "https://player.vimeo.com/video/123456?h=abcdef12",
    ],
    ["loom", "https://www.loom.com/share/abc123def", "https://www.loom.com/embed/abc123def"],
    [
      "dailymotion",
      "https://www.dailymotion.com/video/x8abcd",
      "https://www.dailymotion.com/embed/video/x8abcd",
    ],
    [
      "googleMaps",
      "10 rue de la Paix, Paris",
      "https://www.google.com/maps?q=10%20rue%20de%20la%20Paix%2C%20Paris&z=15&output=embed",
    ],
    [
      "googleMaps",
      "https://www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z/data=!3m1",
      "https://www.google.com/maps?q=Tour%20Eiffel&z=17&output=embed",
    ],
    [
      "googleMaps",
      "https://www.google.fr/maps/@48.85,2.35,12z",
      "https://www.google.com/maps?q=48.85%2C2.35&z=12&output=embed",
    ],
    [
      "googleDocs",
      "https://docs.google.com/document/d/1AbC_d-E/edit?usp=sharing",
      "https://docs.google.com/document/d/1AbC_d-E/preview",
    ],
    [
      "googleSheets",
      "https://docs.google.com/spreadsheets/d/e/2PACX-1x/pubhtml",
      "https://docs.google.com/spreadsheets/d/e/2PACX-1x/pubhtml?widget=true&headers=false",
    ],
    [
      "googleSlides",
      "https://docs.google.com/presentation/d/1xYz/edit#slide=id.p",
      "https://docs.google.com/presentation/d/1xYz/embed?start=false&loop=false",
    ],
    [
      "googleDrive",
      "https://drive.google.com/file/d/1FiLe/view?usp=sharing",
      "https://drive.google.com/file/d/1FiLe/preview",
    ],
    [
      "googleForms",
      "https://docs.google.com/forms/d/e/1FAIpQ/viewform?usp=sf_link",
      "https://docs.google.com/forms/d/e/1FAIpQ/viewform?embedded=true",
    ],
    [
      "officeDocument",
      "https://example.com/files/rapport.docx",
      "https://view.officeapps.live.com/op/embed.aspx?src=https%3A%2F%2Fexample.com%2Ffiles%2Frapport.docx",
    ],
    [
      "figma",
      "https://www.figma.com/design/AbC/Maquette",
      "https://www.figma.com/embed?embed_host=share&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2FAbC%2FMaquette",
    ],
    ["miro", "https://miro.com/app/board/uXjVabc=/", "https://miro.com/app/live-embed/uXjVabc=/"],
    [
      "canva",
      "https://www.canva.com/design/DAF1/xYz/edit",
      "https://www.canva.com/design/DAF1/xYz/view?embed",
    ],
    [
      "spotify",
      "https://open.spotify.com/intl-fr/playlist/37i9dQ",
      "https://open.spotify.com/embed/playlist/37i9dQ",
    ],
    [
      "codepen",
      "https://codepen.io/team/pen/abcXYZ",
      "https://codepen.io/team/embed/abcXYZ?default-tab=result",
    ],
    ["airtable", "https://airtable.com/appAbc/shrXyz", "https://airtable.com/embed/appAbc/shrXyz"],
    ["typeform", "https://acme.typeform.com/to/AbCd12", "https://form.typeform.com/to/AbCd12"],
  ])("%s : %s", (provider, input, expected) => {
    expect(resolveEmbed(provider, input).src).toBe(expected);
  });

  it("refuse un lien d'un autre site ou un lien court illisible", () => {
    expect(resolveEmbed("youtube", "https://evil.example/watch?v=dQw4w9WgXcQ").error).toBe(
      "embedInvalid",
    );
    expect(
      resolveEmbed("googleDocs", "https://docs.google.com.evil.example/document/d/1/edit").error,
    ).toBe("embedInvalid");
    expect(resolveEmbed("googleMaps", "https://maps.app.goo.gl/AbCd").error).toBe("mapsShortLink");
    expect(resolveEmbed("microsoft365", "https://1drv.ms/w/s!Abc").error).toBe("shortLink");
  });

  it("signets et liens PDF : http(s) uniquement, titre lisible", () => {
    expect(resolveLink("exemple.fr/guide.pdf")).toBe("https://exemple.fr/guide.pdf");
    expect(resolveLink("javascript:alert(1)")).toBe("");
    expect(linkTitle("https://exemple.fr/docs/Guide%20VPN.pdf", "pdf")).toBe("Guide VPN.pdf");
    expect(linkTitle("https://www.exemple.fr/page", "web")).toBe("exemple.fr");
  });

  it.skipIf(!fs.existsSync(CSP_FILE))(
    "chaque site intégré est autorisé par la CSP du serveur",
    () => {
      const csp = fs.readFileSync(CSP_FILE, "utf8");
      for (const provider of EMBED_PROVIDERS) {
        for (const frame of provider.frames) {
          expect(csp, `${provider.id} → ${frame}`).toContain(`"https://${frame}"`);
        }
      }
    },
  );
});
