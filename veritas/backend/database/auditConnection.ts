import type { Pool, PoolClient } from "pg";
import { AUDIT_SETTING, currentAuditSetting } from "../utils/platform/auditContext.ts";

const APPLIED = Symbol("veritasAuditSetting");

type TrackedClient = PoolClient & { [APPLIED]?: string };
type ConnectCallback = (
  err: Error | undefined,
  client?: PoolClient,
  release?: PoolClient["release"],
) => void;

/**
 * Makes every connection the pool hands out carry the audit context of the code asking for
 * it (`veritas.audit`, read by the audit triggers). pool.query() goes through connect() too.
 *
 * The setting stays on the connection between uses: it is only sent again when it differs,
 * so pollers and reads, which run without context, cost no extra round trip.
 */
export function instrumentAuditPool<P extends Pool>(pool: P): P {
  const connect = pool.connect.bind(pool) as () => Promise<PoolClient>;
  function connectWithAuditContext(cb?: ConnectCallback): Promise<PoolClient> | undefined {
    // Read here, synchronously: the client may be handed out later from another context.
    const desired = currentAuditSetting();
    const ready = connect().then(async (client) => {
      const tracked = client as TrackedClient;
      if ((tracked[APPLIED] ?? "") !== desired) {
        try {
          await client.query("SELECT set_config($1, $2, false)", [AUDIT_SETTING, desired]);
        } catch (err) {
          client.release(err as Error);
          throw err;
        }
        tracked[APPLIED] = desired;
      }
      return client;
    });
    if (typeof cb === "function") {
      ready.then(
        (client) => cb(undefined, client, client.release),
        (err: Error) => cb(err),
      );
      return undefined;
    }
    return ready;
  }
  (pool as unknown as { connect: typeof connectWithAuditContext }).connect =
    connectWithAuditContext;
  return pool;
}
