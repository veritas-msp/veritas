/**
 * Intégrations proposées par le menu « + » / « / » de l'éditeur de la base de connaissance.
 *
 * Chaque fournisseur transforme ce que l'utilisateur colle (lien de la barre d'adresse, lien
 * de partage ou code `<iframe>` d'intégration) en adresse intégrable. L'adresse produite doit
 * appartenir à `frames` : ces mêmes origines sont autorisées par la CSP (`frame-src`) dans
 * backend/middleware/securityHeaders.js. Ajouter un fournisseur = l'ajouter aux deux endroits.
 *
 * `node` : "video" (bloc vidéo existant, 16:9) ou "embed" (bloc d'intégration générique).
 * `size` : hauteur du cadre d'un bloc "embed" (wide = 16:9, medium, tall, audio).
 */

const YOUTUBE_ID = /^[\w-]{11}$/;

/** Extrait l'URL d'un texte collé : lien brut, lien sans schéma ou code `<iframe src="…">`. */
export function readEmbedInput(raw) {
  const text = String(raw || "").trim();
  if (!text) return { text: "", url: null };
  const iframe = text.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  const candidate = (iframe ? iframe[1] : text).replace(/&amp;/g, "&").trim();
  if (!candidate || /\s/.test(candidate) || !/[./]/.test(candidate)) return { text, url: null };
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) ? candidate : `https://${candidate}`,
    );
    if (url.protocol !== "https:" && url.protocol !== "http:") return { text, url: null };
    if (!url.hostname.includes(".")) return { text, url: null };
    return { text, url };
  } catch {
    return { text, url: null };
  }
}

function hostIs(url, ...hosts) {
  const host = String(url?.hostname || "").toLowerCase();
  return hosts.some((item) => host === item || host.endsWith(`.${item}`));
}

function frameAllowed(src, frames) {
  try {
    const url = new URL(src);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return frames.some((item) =>
      item.startsWith("*.") ? host.endsWith(item.slice(1)) : host === item,
    );
  } catch {
    return false;
  }
}

function parseSeconds(value) {
  const raw = String(value || "").trim();
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

function youtube({ url }) {
  if (!hostIs(url, "youtube.com", "youtu.be", "youtube-nocookie.com")) return null;
  const list = url.searchParams.get("list");
  if (url.pathname === "/playlist" && list) {
    return `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(list)}`;
  }
  let id = null;
  if (hostIs(url, "youtu.be")) id = url.pathname.split("/")[1];
  else if (url.pathname === "/watch") id = url.searchParams.get("v");
  else id = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/)?.[1];
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const start = parseSeconds(url.searchParams.get("t") || url.searchParams.get("start"));
  return `https://www.youtube.com/embed/${id}${start ? `?start=${start}` : ""}`;
}

function vimeo({ url }) {
  if (!hostIs(url, "vimeo.com")) return null;
  const match = url.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?/i);
  if (!match) return null;
  const hash = match[2] || url.searchParams.get("h");
  return `https://player.vimeo.com/video/${match[1]}${hash ? `?h=${hash}` : ""}`;
}

function loom({ url }) {
  if (!hostIs(url, "loom.com")) return null;
  const id = url.pathname.match(/^\/(?:share|embed)\/([a-z0-9]+)/i)?.[1];
  return id ? `https://www.loom.com/embed/${id}` : null;
}

function dailymotion({ url }) {
  let id = null;
  if (hostIs(url, "dai.ly")) id = url.pathname.split("/")[1];
  else if (hostIs(url, "dailymotion.com")) {
    id = url.pathname.match(/^\/(?:embed\/)?video\/([a-z0-9]+)/i)?.[1];
  }
  return id && /^[a-z0-9]+$/i.test(id) ? `https://www.dailymotion.com/embed/video/${id}` : null;
}

function googleMaps({ url, text }) {
  const mapsEmbed = (query, zoom) =>
    `https://www.google.com/maps?q=${encodeURIComponent(query)}&z=${zoom || 15}&output=embed`;
  if (!url) return text && !/[<>]/.test(text) ? mapsEmbed(text) : null;
  if (hostIs(url, "goo.gl", "app.goo.gl")) return { error: "mapsShortLink" };
  if (
    !hostIs(
      url,
      "google.com",
      "google.fr",
      "google.de",
      "google.it",
      "google.es",
      "google.be",
      "google.ch",
      "google.ca",
      "google.co.uk",
    )
  ) {
    return null;
  }
  if (!url.pathname.startsWith("/maps") && !hostIs(url, "maps.google.com")) return null;
  if (url.pathname.startsWith("/maps/embed")) {
    return `https://www.google.com${url.pathname}${url.search}`;
  }
  const at = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/);
  const zoom = at?.[3] ? Math.round(Number(at[3])) : undefined;
  const named = url.pathname.match(/\/maps\/(?:place|search)\/([^/@]+)/)?.[1];
  if (named) return mapsEmbed(decodeURIComponent(named.replace(/\+/g, " ")), zoom);
  const query = url.searchParams.get("q") || url.searchParams.get("query");
  if (query) return mapsEmbed(query, zoom);
  if (at) return mapsEmbed(`${at[1]},${at[2]}`, zoom);
  return null;
}

function openStreetMap({ url }) {
  if (!hostIs(url, "openstreetmap.org")) return null;
  if (url.pathname.startsWith("/export/embed.html")) {
    return `https://www.openstreetmap.org${url.pathname}${url.search}`;
  }
  const fromHash = url.hash.match(/map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  const lat = Number(fromHash?.[2] ?? url.searchParams.get("mlat"));
  const lon = Number(fromHash?.[3] ?? url.searchParams.get("mlon"));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    (!fromHash && !url.searchParams.get("mlat"))
  ) {
    return null;
  }
  const zoom = Number(fromHash?.[1] || url.searchParams.get("zoom") || 15);
  const span = 360 / 2 ** Math.max(1, Math.min(19, zoom));
  const bbox = [lon - span, lat - span / 2, lon + span, lat + span / 2]
    .map((value) => value.toFixed(5))
    .join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`;
}

function googleDrive({ url }) {
  if (hostIs(url, "docs.google.com"))
    return googleDocs({ url }) || googleSheets({ url }) || googleSlides({ url });
  if (!hostIs(url, "drive.google.com")) return null;
  const file = url.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || url.searchParams.get("id");
  const folder = url.pathname.match(/\/folders\/([\w-]+)/)?.[1];
  if (folder) return `https://drive.google.com/embeddedfolderview?id=${folder}#list`;
  if (url.pathname.startsWith("/embeddedfolderview")) return url.href;
  return file && /^[\w-]+$/.test(file) ? `https://drive.google.com/file/d/${file}/preview` : null;
}

/** Document Google partagé (`/d/ID`) ou publié sur le web (`/d/e/ID`). */
function googleDocsKind(url, kind, sharedEnd, publishedEnd) {
  if (!hostIs(url, "docs.google.com")) return null;
  const published = url.pathname.match(new RegExp(`^/${kind}/d/e/([\\w-]+)`))?.[1];
  if (published) return `https://docs.google.com/${kind}/d/e/${published}${publishedEnd}`;
  const id = url.pathname.match(new RegExp(`^/${kind}/d/([\\w-]+)`))?.[1];
  return id ? `https://docs.google.com/${kind}/d/${id}${sharedEnd}` : null;
}

function googleDocs({ url }) {
  return googleDocsKind(url, "document", "/preview", "/pub?embedded=true");
}

function googleSheets({ url }) {
  return googleDocsKind(url, "spreadsheets", "/preview", "/pubhtml?widget=true&headers=false");
}

function googleSlides({ url }) {
  const end = "/embed?start=false&loop=false";
  return googleDocsKind(url, "presentation", end, end);
}

function googleForms({ url }) {
  if (!hostIs(url, "docs.google.com")) return null;
  const id = url.pathname.match(/^\/forms\/d\/e\/([\w-]+)/)?.[1];
  return id ? `https://docs.google.com/forms/d/e/${id}/viewform?embedded=true` : null;
}

function googleCalendar({ url }) {
  if (!hostIs(url, "calendar.google.com")) return null;
  if (url.pathname.startsWith("/calendar/embed")) {
    return `https://calendar.google.com${url.pathname}${url.search}`;
  }
  let source = url.searchParams.get("src");
  const cid = url.searchParams.get("cid");
  if (!source && cid) {
    try {
      source = window.atob(cid.replace(/-/g, "+").replace(/_/g, "/"));
    } catch {
      source = cid;
    }
  }
  if (!source) {
    source = decodeURIComponent(url.pathname.match(/\/calendar\/ical\/([^/]+)\//)?.[1] || "");
  }
  return source
    ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(source)}`
    : null;
}

function microsoft365({ url }) {
  if (hostIs(url, "1drv.ms")) return { error: "shortLink" };
  if (hostIs(url, "onedrive.live.com")) {
    const next = new URL(url.href);
    next.pathname = "/embed";
    return next.href;
  }
  if (hostIs(url, "sharepoint.com")) {
    const next = new URL(url.href);
    next.searchParams.set("action", "embedview");
    return next.href;
  }
  return null;
}

function officeDocument({ url }) {
  if (hostIs(url, "view.officeapps.live.com")) return url.href;
  if (url.protocol !== "https:") return null;
  return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url.href)}`;
}

function microsoftForms({ url }) {
  if (!hostIs(url, "forms.office.com", "forms.microsoft.com", "forms.cloud.microsoft")) return null;
  const next = new URL(url.href);
  next.searchParams.set("embed", "true");
  return next.href;
}

function powerBi({ url }) {
  if (!hostIs(url, "app.powerbi.com")) return null;
  return /^\/(?:view|reportEmbed)/i.test(url.pathname) ? url.href : null;
}

function figma({ url }) {
  if (hostIs(url, "embed.figma.com")) return url.href;
  if (!hostIs(url, "figma.com")) return null;
  if (url.pathname.startsWith("/embed")) return `https://www.figma.com${url.pathname}${url.search}`;
  if (!/^\/(?:file|design|proto|board|slides|deck)\//.test(url.pathname)) return null;
  return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url.href)}`;
}

function miro({ url }) {
  if (!hostIs(url, "miro.com")) return null;
  const id = url.pathname.match(/^\/app\/(?:board|live-embed)\/([^/?#]+)/)?.[1];
  return id ? `https://miro.com/app/live-embed/${id}/` : null;
}

function canva({ url }) {
  if (!hostIs(url, "canva.com")) return null;
  const match = url.pathname.match(/^\/design\/([\w-]+)\/([\w-]+)/);
  return match ? `https://www.canva.com/design/${match[1]}/${match[2]}/view?embed` : null;
}

function spotify({ url }) {
  if (!hostIs(url, "open.spotify.com")) return null;
  const match = url.pathname.match(
    /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|episode|show|artist)\/([a-z0-9]+)/i,
  );
  return match ? `https://open.spotify.com/embed/${match[1]}/${match[2]}` : null;
}

function soundcloud({ url }) {
  if (hostIs(url, "w.soundcloud.com")) return url.href;
  if (!hostIs(url, "soundcloud.com") || url.pathname.split("/").filter(Boolean).length < 1)
    return null;
  const clean = `https://soundcloud.com${url.pathname}`;
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(clean)}&visual=true`;
}

function codepen({ url }) {
  if (!hostIs(url, "codepen.io")) return null;
  const match = url.pathname.match(/^\/([\w-]+)\/(?:pen|full|details|embed)\/([\w-]+)/);
  return match ? `https://codepen.io/${match[1]}/embed/${match[2]}?default-tab=result` : null;
}

function airtable({ url }) {
  if (!hostIs(url, "airtable.com")) return null;
  const match = url.pathname.match(/^\/(?:embed\/)?((?:app\w+\/)?shr\w+)/);
  return match ? `https://airtable.com/embed/${match[1]}` : null;
}

function typeform({ url }) {
  if (!hostIs(url, "typeform.com")) return null;
  const id = url.pathname.match(/^\/to\/([\w-]+)/)?.[1];
  return id ? `https://form.typeform.com/to/${id}` : null;
}

function calendly({ url }) {
  if (!hostIs(url, "calendly.com")) return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (!path || path === "/") return null;
  const domain = typeof window !== "undefined" ? window.location.hostname : "";
  return `https://calendly.com${path}?embed_type=Inline&embed_domain=${encodeURIComponent(domain)}`;
}

export const EMBED_GROUPS = ["embedVideo", "embedMaps", "embedDocs", "embedDesign", "embedTools"];

export const EMBED_PROVIDERS = [
  {
    id: "youtube",
    name: "YouTube",
    group: "embedVideo",
    node: "video",
    icon: "logos:youtube-icon",
    keywords: "video vidéo",
    frames: ["www.youtube.com"],
    example: "https://www.youtube.com/watch?v=…",
    toEmbed: youtube,
  },
  {
    id: "vimeo",
    name: "Vimeo",
    group: "embedVideo",
    node: "video",
    icon: "logos:vimeo-icon",
    keywords: "video vidéo",
    frames: ["player.vimeo.com"],
    example: "https://vimeo.com/…",
    toEmbed: vimeo,
  },
  {
    id: "loom",
    name: "Loom",
    group: "embedVideo",
    node: "video",
    icon: "logos:loom-icon",
    keywords: "video vidéo screen",
    frames: ["www.loom.com"],
    example: "https://www.loom.com/share/…",
    toEmbed: loom,
  },
  {
    id: "dailymotion",
    name: "Dailymotion",
    group: "embedVideo",
    node: "video",
    icon: "simple-icons:dailymotion",
    keywords: "video vidéo",
    frames: ["www.dailymotion.com"],
    example: "https://www.dailymotion.com/video/…",
    toEmbed: dailymotion,
  },
  {
    id: "spotify",
    name: "Spotify",
    group: "embedVideo",
    node: "embed",
    size: "audio",
    icon: "logos:spotify-icon",
    keywords: "audio musique music podcast",
    frames: ["open.spotify.com"],
    example: "https://open.spotify.com/…",
    toEmbed: spotify,
  },
  {
    id: "soundcloud",
    name: "SoundCloud",
    group: "embedVideo",
    node: "embed",
    size: "audio",
    icon: "logos:soundcloud",
    keywords: "audio musique music podcast",
    frames: ["w.soundcloud.com"],
    example: "https://soundcloud.com/…",
    toEmbed: soundcloud,
  },
  {
    id: "googleMaps",
    name: "Google Maps",
    group: "embedMaps",
    node: "embed",
    size: "medium",
    icon: "logos:google-maps",
    keywords: "carte map plan adresse address",
    acceptsText: true,
    frames: ["www.google.com"],
    example: "10 rue de la Paix, Paris",
    toEmbed: googleMaps,
  },
  {
    id: "openStreetMap",
    name: "OpenStreetMap",
    group: "embedMaps",
    node: "embed",
    size: "medium",
    icon: "simple-icons:openstreetmap",
    color: "#7ebc6f",
    keywords: "carte map plan osm",
    frames: ["www.openstreetmap.org"],
    example: "https://www.openstreetmap.org/#map=…",
    toEmbed: openStreetMap,
  },
  {
    id: "googleDrive",
    name: "Google Drive",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "logos:google-drive",
    keywords: "pdf fichier file dossier folder",
    frames: ["drive.google.com", "docs.google.com"],
    example: "https://drive.google.com/file/d/…",
    toEmbed: googleDrive,
  },
  {
    id: "googleDocs",
    name: "Google Docs",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "simple-icons:googledocs",
    color: "#4285f4",
    keywords: "document texte",
    frames: ["docs.google.com"],
    example: "https://docs.google.com/document/d/…",
    toEmbed: googleDocs,
  },
  {
    id: "googleSheets",
    name: "Google Sheets",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "simple-icons:googlesheets",
    color: "#34a853",
    keywords: "tableur spreadsheet tableau",
    frames: ["docs.google.com"],
    example: "https://docs.google.com/spreadsheets/d/…",
    toEmbed: googleSheets,
  },
  {
    id: "googleSlides",
    name: "Google Slides",
    group: "embedDocs",
    node: "embed",
    size: "wide",
    icon: "simple-icons:googleslides",
    color: "#f4b400",
    keywords: "présentation presentation diaporama",
    frames: ["docs.google.com"],
    example: "https://docs.google.com/presentation/d/…",
    toEmbed: googleSlides,
  },
  {
    id: "googleForms",
    name: "Google Forms",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "simple-icons:googleforms",
    color: "#7248b9",
    keywords: "formulaire form sondage",
    frames: ["docs.google.com"],
    example: "https://docs.google.com/forms/d/e/…/viewform",
    toEmbed: googleForms,
  },
  {
    id: "googleCalendar",
    name: "Google Agenda",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "logos:google-calendar",
    keywords: "agenda calendar calendrier",
    frames: ["calendar.google.com"],
    example: "https://calendar.google.com/calendar/embed?src=…",
    toEmbed: googleCalendar,
  },
  {
    id: "microsoft365",
    name: "OneDrive / SharePoint",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "logos:microsoft-onedrive",
    keywords: "office word excel powerpoint microsoft 365 sharepoint onedrive",
    frames: ["onedrive.live.com", "*.sharepoint.com"],
    example: "https://….sharepoint.com/:w:/…",
    toEmbed: microsoft365,
  },
  {
    id: "officeDocument",
    labelKey: "officeDocument",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "mdi:microsoft-office",
    color: "#d83b01",
    keywords: "office word excel powerpoint docx xlsx pptx",
    frames: ["view.officeapps.live.com"],
    example: "https://exemple.com/fichier.docx",
    toEmbed: officeDocument,
  },
  {
    id: "microsoftForms",
    name: "Microsoft Forms",
    group: "embedDocs",
    node: "embed",
    size: "tall",
    icon: "mdi:form-select",
    color: "#008272",
    keywords: "formulaire form sondage microsoft",
    frames: ["forms.office.com", "forms.microsoft.com", "forms.cloud.microsoft"],
    example: "https://forms.office.com/r/…",
    toEmbed: microsoftForms,
  },
  {
    id: "powerBi",
    name: "Power BI",
    group: "embedDocs",
    node: "embed",
    size: "wide",
    icon: "logos:microsoft-power-bi",
    keywords: "rapport report dashboard tableau de bord",
    frames: ["app.powerbi.com"],
    example: "https://app.powerbi.com/view?r=…",
    toEmbed: powerBi,
  },
  {
    id: "figma",
    name: "Figma",
    group: "embedDesign",
    node: "embed",
    size: "wide",
    icon: "logos:figma",
    keywords: "design maquette prototype",
    frames: ["www.figma.com", "embed.figma.com"],
    example: "https://www.figma.com/design/…",
    toEmbed: figma,
  },
  {
    id: "miro",
    name: "Miro",
    group: "embedDesign",
    node: "embed",
    size: "wide",
    icon: "logos:miro-icon",
    keywords: "tableau blanc whiteboard schéma",
    frames: ["miro.com"],
    example: "https://miro.com/app/board/…",
    toEmbed: miro,
  },
  {
    id: "canva",
    name: "Canva",
    group: "embedDesign",
    node: "embed",
    size: "wide",
    icon: "simple-icons:canva",
    color: "#00c4cc",
    keywords: "design présentation affiche",
    frames: ["www.canva.com"],
    example: "https://www.canva.com/design/…/view",
    toEmbed: canva,
  },
  {
    id: "codepen",
    name: "CodePen",
    group: "embedDesign",
    node: "embed",
    size: "medium",
    icon: "logos:codepen-icon",
    keywords: "code html css javascript",
    frames: ["codepen.io"],
    example: "https://codepen.io/…/pen/…",
    toEmbed: codepen,
  },
  {
    id: "airtable",
    name: "Airtable",
    group: "embedTools",
    node: "embed",
    size: "tall",
    icon: "logos:airtable",
    keywords: "base tableau table",
    frames: ["airtable.com"],
    example: "https://airtable.com/shr…",
    toEmbed: airtable,
  },
  {
    id: "typeform",
    name: "Typeform",
    group: "embedTools",
    node: "embed",
    size: "tall",
    icon: "logos:typeform-icon",
    keywords: "formulaire form sondage",
    frames: ["form.typeform.com"],
    example: "https://form.typeform.com/to/…",
    toEmbed: typeform,
  },
  {
    id: "calendly",
    name: "Calendly",
    group: "embedTools",
    node: "embed",
    size: "tall",
    icon: "simple-icons:calendly",
    color: "#006bff",
    keywords: "rendez-vous meeting agenda réservation",
    frames: ["calendly.com"],
    example: "https://calendly.com/…",
    toEmbed: calendly,
  },
];

const PROVIDERS_BY_ID = new Map(EMBED_PROVIDERS.map((provider) => [provider.id, provider]));

export function getEmbedProvider(id) {
  return PROVIDERS_BY_ID.get(id) || null;
}

/**
 * Transforme la saisie de l'utilisateur pour un fournisseur.
 * Renvoie `{ src, url }` (adresse à intégrer, lien d'origine) ou `{ error }` (clé de message).
 */
export function resolveEmbed(providerId, raw) {
  const provider = getEmbedProvider(providerId);
  if (!provider) return { error: "embedInvalid" };
  const input = readEmbedInput(raw);
  if (!input.url && !(provider.acceptsText && input.text)) return { error: "embedInvalid" };
  let result = null;
  try {
    result = provider.toEmbed(input);
  } catch {
    result = null;
  }
  if (result && typeof result === "object" && result.error) return { error: result.error };
  if (typeof result !== "string" || !frameAllowed(result, provider.frames)) {
    return { error: "embedInvalid" };
  }
  return { src: result, url: input.url ? input.url.href : result };
}

/** Lien de signet / PDF : http(s) uniquement, sans espace. */
export function resolveLink(raw) {
  const { url } = readEmbedInput(raw);
  return url ? url.href : "";
}

/** Titre lisible d'un lien : nom du fichier pour un PDF, sinon le domaine. */
export function linkTitle(href, kind) {
  try {
    const url = new URL(href, typeof window !== "undefined" ? window.location.href : undefined);
    if (kind === "pdf") {
      const file = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
      if (file) return file;
    }
    return url.hostname.replace(/^www\./, "") || href;
  } catch {
    return href;
  }
}
