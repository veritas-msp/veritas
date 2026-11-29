// Fields the Veritas middlewares add to Express requests.
import type { SessionUser } from "./session.ts";

declare global {
  namespace Express {
    interface Request {
      /** Request id (X-Request-Id), set by requestLogger. */
      id?: string;
      /** Decoded session token, set by verifyJWT. */
      user?: SessionUser;
      /** Raw JSON body, kept for webhook signature checks. */
      rawBody?: Buffer;
    }
  }
}

declare module "http" {
  interface IncomingMessage {
    rawBody?: Buffer;
  }
}

export {};
