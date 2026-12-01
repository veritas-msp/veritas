const buckets = new Map();
const MAX_WINDOW_MS = 60 * 60_000;
// Drop expired buckets so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now - bucket.start >= MAX_WINDOW_MS) buckets.delete(key);
  }
}, 10 * 60_000).unref?.();
const isProduction = process.env.NODE_ENV === "production";
function clientIp(req) {
  const ip = req.ip || req.socket?.remoteAddress;
  if (ip) return ip;
  return "unknown";
}
export function createRateLimiter({
  windowMs = 60_000,
  max = 20,
  message,
  name = "default",
  skipInDevelopment = true,
} = {}) {
  const limitMessage = message || "Too many requests. Please try again in a few minutes.";
  return (req, res, next) => {
    if (skipInDevelopment && !isProduction) {
      return next();
    }
    const key = `${name}:${clientIp(req)}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      bucket = {
        start: now,
        count: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((windowMs - (now - bucket.start)) / 1000)));
      return res.status(429).json({
        error: limitMessage,
        code: "RATE_LIMITED",
      });
    }
    return next();
  };
}
/**
 * Counts only failed attempts per client IP (e.g. wrong enrollment codes), so a site enrolling
 * many machines behind one NAT is not throttled while code guessing is.
 * `isBlocked(req)` → seconds to wait (0 when allowed); `fail(req)` records a failure.
 */
export function createFailureLimiter({
  windowMs = 15 * 60_000,
  max = 10,
  name = "failures",
} = {}) {
  const keyOf = (req) => `${name}:${clientIp(req)}`;
  const current = (req) => {
    const bucket = buckets.get(keyOf(req));
    if (!bucket || Date.now() - bucket.start >= windowMs) return null;
    return bucket;
  };
  return {
    isBlocked(req) {
      const bucket = current(req);
      if (!bucket || bucket.count < max) return 0;
      return Math.max(1, Math.ceil((windowMs - (Date.now() - bucket.start)) / 1000));
    },
    fail(req) {
      let bucket = current(req);
      if (!bucket) {
        bucket = { start: Date.now(), count: 0 };
        buckets.set(keyOf(req), bucket);
      }
      bucket.count += 1;
      return bucket.count;
    },
    reset(req) {
      buckets.delete(keyOf(req));
    },
  };
}
/** Wrong enrollment codes: 10 per IP per 15 minutes, then locked until the window ends. */
export const rmmEnrollFailureLimit = createFailureLimiter({
  name: "rmm-enroll-fail",
  windowMs: 15 * 60_000,
  max: 10,
});
export const loginRateLimit = createRateLimiter({
  name: "login",
  windowMs: 15 * 60_000,
  max: 20,
  message: "Too many login attempts. Please try again later.",
});
export const forgotPasswordRateLimit = createRateLimiter({
  name: "forgot-password",
  windowMs: 60 * 60_000,
  max: 8,
  message: "Too many password reset requests. Please try again later.",
});
export const resetPasswordRateLimit = createRateLimiter({
  name: "reset-password",
  windowMs: 15 * 60_000,
  max: 15,
  message: "Too many password reset attempts. Please try again later.",
});
export const mfaLoginRateLimit = createRateLimiter({
  name: "mfa-login",
  windowMs: 15 * 60_000,
  max: 30,
  message: "Too many MFA attempts. Please try again later.",
});
export const rmmEnrollRateLimit = createRateLimiter({
  name: "rmm-enroll",
  windowMs: 60 * 60_000,
  max: 40,
  message: "Too many RMM enrollment attempts. Please try again later.",
  skipInDevelopment: false,
});
export const setupRateLimit = createRateLimiter({
  name: "setup",
  windowMs: 60_000,
  max: 120,
  message: "Too many requests to the setup wizard.",
});
export const setupMigrateRateLimit = createRateLimiter({
  name: "setup-migrate",
  windowMs: 60_000,
  max: 200,
  message: "Too many migration requests. Wait one minute, then try again.",
  skipInDevelopment: false,
});
export const publicKnowledgeRateLimit = createRateLimiter({
  name: "public-knowledge",
  windowMs: 60_000,
  max: 90,
  message: "Too many requests. Please try again in a minute.",
  skipInDevelopment: false,
});
export function resetRateLimitBuckets() {
  buckets.clear();
}
