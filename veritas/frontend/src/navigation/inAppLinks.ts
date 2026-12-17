import { parseAgentPath } from "./agentRoutes";

/** Pages that open in a Veritas tab of their own (the tab bar's detail tabs). */
const DETAIL_TAB_DOC_TYPES = new Set([
  "ContratDetail",
  "ContactDetail",
  "PrestataireDetail",
  "Equipment",
  "EquipmentDetail",
  "JobDetail",
  "InstanceDetail",
  "ComputerFleetStats",
  "MonitoringDetail",
  "CampaignDetail",
  "ProjectDetail",
  "AntivirusDetail",
  "AntispamDetail",
  "TenantDetail",
  "TicketDetail",
  "TicketSalesDetail",
  "KnowledgeBaseArticle",
]);

export type InAppLink = {
  /** Path and query to navigate to, e.g. `/tickets/42`. */
  path: string;
  docType: string;
  data: Record<string, unknown> | null;
  /** The page opens in a Veritas tab of its own (detail pages). */
  opensTab: boolean;
};

type ParsedAgentPath = {
  docType: string;
  data: Record<string, unknown> | null;
} | null;

/**
 * A link to a page of this Veritas (same origin, known agent route), or null: files,
 * the API, the client portal and other sites are left to the browser.
 */
export function resolveInAppLink(href: string, currentHref: string): InAppLink | null {
  if (!href) return null;
  let url: URL;
  let current: URL;
  try {
    current = new URL(currentHref);
    url = new URL(href, current);
  } catch {
    return null;
  }
  if (url.origin !== current.origin) return null;
  const parsed = parseAgentPath(url.pathname, url.search) as ParsedAgentPath;
  if (!parsed || parsed.docType === "Home") return null;
  return {
    path: `${url.pathname}${url.search}`,
    docType: parsed.docType,
    data: parsed.data ?? null,
    opensTab: DETAIL_TAB_DOC_TYPES.has(parsed.docType),
  };
}

/**
 * Whether a click on a link would open a browser tab that should be a Veritas tab: a
 * plain or middle click on a `target="_blank"` link. Ctrl, Cmd, Shift and Alt keep the
 * browser's own behaviour.
 */
export function isNewTabLinkClick(
  event: {
    button: number;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    defaultPrevented: boolean;
  },
  anchor: { target?: string | null; hasAttribute(name: string): boolean } | null,
): boolean {
  if (!anchor || event.defaultPrevented) return false;
  if (event.button !== 0 && event.button !== 1) return false;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
  if (anchor.hasAttribute("download")) return false;
  return String(anchor.target || "").toLowerCase() === "_blank";
}
