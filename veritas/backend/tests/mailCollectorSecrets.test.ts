import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-in for the collectors table (singleton JSON row).
const db = { collectors: [] as unknown[], queries: [] as string[] };
const client = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    db.queries.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
    if (/FOR UPDATE/.test(sql)) return { rows: [{ data: db.collectors }] };
    if (/^\s*INSERT INTO v_b_ticket_mail_collectors_config/.test(sql)) {
      db.collectors = JSON.parse(String(params[1]));
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  }),
  release: vi.fn(),
};
const pool = {
  connect: vi.fn(async () => client),
  query: vi.fn(async (sql: string) => {
    if (/FROM v_b_ticket_mail_collectors_config/.test(sql)) {
      return { rows: [{ data: db.collectors }] };
    }
    return { rows: [] };
  }),
};
vi.mock("../database/db.js", () => ({ pool }));

const {
  collectorsHavePlainSecrets,
  decryptCollectorSecret,
  decryptCollectorSecrets,
  encryptCollectorSecret,
  encryptCollectorSecrets,
  isEncryptedCollectorSecret,
} = await import("../services/mail/mailCollectorSecrets.js");
const { loadMailCollectorsRaw, migrateMailCollectorSecretsAtRest, updateMailCollectorsLocked } =
  await import("../services/tickets/ticketAutomationConfigStore.js");
const { appendCollectorLogInConfig, buildImapClientConfig, incrementCollectorStats } =
  await import("../services/mail/mailCollectorIngest.js");

beforeEach(() => {
  db.collectors = [];
  db.queries = [];
});

describe("collector secrets are encrypted at rest", () => {
  it("round-trips a secret and never stores it in clear", () => {
    const stored = encryptCollectorSecret("hunter2");
    expect(isEncryptedCollectorSecret(stored)).toBe(true);
    expect(stored).not.toContain("hunter2");
    expect(decryptCollectorSecret(stored)).toBe("hunter2");
  });

  it("is idempotent and keeps legacy plain values readable", () => {
    const once = encryptCollectorSecret("s3cret");
    expect(encryptCollectorSecret(once)).toBe(once);
    expect(decryptCollectorSecret("legacy-plain")).toBe("legacy-plain");
    expect(encryptCollectorSecret("")).toBe("");
  });

  it("gives an empty secret, not the cipher, when it cannot be decrypted", () => {
    expect(decryptCollectorSecret("enc:v1:00:00:00")).toBe("");
  });

  it("encrypts every secret field of every collector, and only those", () => {
    const rows = [
      {
        id: "c1",
        username: "helpdesk",
        password: "p",
        clientSecret: "cs",
        refreshToken: "rt",
        serviceAccountJson: '{"k":1}',
        inboundToken: "tok",
      },
    ];
    const [enc] = encryptCollectorSecrets(rows);
    expect(enc.username).toBe("helpdesk");
    for (const field of [
      "password",
      "clientSecret",
      "refreshToken",
      "serviceAccountJson",
      "inboundToken",
    ]) {
      expect(isEncryptedCollectorSecret(enc[field])).toBe(true);
    }
    expect(collectorsHavePlainSecrets(rows)).toBe(true);
    expect(collectorsHavePlainSecrets([enc])).toBe(false);
    expect(decryptCollectorSecrets([enc])).toEqual(rows);
  });
});

describe("collectors store", () => {
  it("migrates plain secrets once, then writes nothing", async () => {
    db.collectors = [{ id: "c1", password: "plain-pass", logs: [] }];
    expect(await migrateMailCollectorSecretsAtRest()).toBe(true);
    expect(isEncryptedCollectorSecret((db.collectors[0] as { password: string }).password)).toBe(
      true,
    );
    expect(await migrateMailCollectorSecretsAtRest()).toBe(false);
    const [loaded] = await loadMailCollectorsRaw();
    expect(loaded.password).toBe("plain-pass");
  });

  it("locks the row and saves secrets encrypted", async () => {
    await updateMailCollectorsLocked(() => [{ id: "c1", password: "new" }]);
    expect(db.queries).toContain("SELECT data");
    expect(db.queries).toContain("COMMIT");
    expect((db.collectors[0] as { password: string }).password).not.toBe("new");
    const [loaded] = await loadMailCollectorsRaw();
    expect(loaded.password).toBe("new");
  });

  it("status writes touch only the status of their collector", async () => {
    const stored = encryptCollectorSecrets([
      { id: "c1", name: "Support", password: "p1", logs: [], stats: {} },
      { id: "c2", name: "Other", password: "p2" },
    ]);
    db.collectors = JSON.parse(JSON.stringify(stored));
    await appendCollectorLogInConfig("c1", "info", "checked");
    await incrementCollectorStats("c1", { inspected: 2, attached: 1, ignored: 1 });
    const [c1, c2] = db.collectors as [Record<string, unknown>, Record<string, unknown>];
    expect(c2).toEqual(stored[1]);
    expect(c1.password).toBe(stored[0].password);
    expect(c1.name).toBe("Support");
    expect((c1.logs as { message: string }[])[0]?.message).toBe("checked");
    expect(c1.lastCheckedAt).toBeTruthy();
    expect(c1.stats).toEqual({ collected: 2, validated: 1, ignored: 1 });
  });

  it("writes nothing for an unknown collector", async () => {
    db.collectors = [{ id: "c1" }];
    await appendCollectorLogInConfig("missing", "info", "x");
    expect(db.queries).toContain("ROLLBACK");
    expect(db.queries).not.toContain("COMMIT");
  });
});

describe("IMAP TLS", () => {
  it("verifies certificates by default", () => {
    expect(buildImapClientConfig({ server: "imap.example.com" }).tls.rejectUnauthorized).toBe(true);
  });
  it("keeps an explicit opt-out", () => {
    const config = buildImapClientConfig({ validateCertMode: "no-validate-cert" });
    expect(config.tls.rejectUnauthorized).toBe(false);
  });
});
