/**
 * Cross-site request forgery guard for cookie sessions.
 *
 * SameSite cookies already keep the session cookie off most cross-site requests, but a
 * "same-site" page (a sibling sub-domain, another port on the same host) still gets it, and
 * CORS only hides the response: a form posted from such a page is processed. A browser tells
 * where a request comes from (Sec-Fetch-Site, Origin); a state-changing request that carries
 * the session cookie and comes from another origin than the ones CORS allows is refused.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SESSION_COOKIES = ["token", "impersonator_token"];

function carriesSessionCookie(req) {
  return SESSION_COOKIES.some((name) => Boolean(req.cookies?.[name]));
}

/**
 * @param {(origin: string) => boolean} isOriginAllowed same rule as the CORS configuration
 */
export function createCrossSiteWriteGuard(isOriginAllowed) {
  return function rejectCrossSiteWrites(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!carriesSessionCookie(req)) return next();
    const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    const origin = String(req.headers.origin || "").trim();
    // Same document origin, or typed / bookmarked by the user: nothing to check.
    if (fetchSite === "same-origin" || fetchSite === "none") return next();
    if (fetchSite === "cross-site" || fetchSite === "same-site") {
      if (origin && origin !== "null" && isOriginAllowed(origin)) return next();
      return refuse(res);
    }
    // Older browsers without Fetch Metadata: judge by Origin when they send one.
    if (!origin) return next();
    if (origin === "null" || !isOriginAllowed(origin)) {
      return isSameHost(req, origin) ? next() : refuse(res);
    }
    return next();
  };
}

function isSameHost(req, origin) {
  let originHost;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = [req.headers.host, String(req.headers["x-forwarded-host"] || "").split(",")[0]]
    .map((h) =>
      String(h || "")
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean);
  return hosts.includes(originHost);
}

function refuse(res) {
  return res.status(403).json({
    error: "Cross-site request refused.",
    code: "CROSS_SITE_REQUEST",
  });
}
