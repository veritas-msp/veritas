import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ urls: [] as string[] }));

vi.mock("node-fetch", async () => {
  const { Response } = await import("node-fetch");
  return {
    default: vi.fn(async (url: string) => {
      calls.urls.push(url);
      if (new URL(url).searchParams.has("site")) {
        return new Response(JSON.stringify({ status: 400, fields: { site: ["Unknown field."] } }), {
          status: 400,
        });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200 });
    }),
  };
});
vi.mock("../utils/platform/settingsHelper.js", () => ({ getSettingsMap: vi.fn(async () => ({})) }));

const { checkmkFetch, resetCheckmkSiteParamSupport } =
  await import("../routes/integrations/checkmk/utils.js");

beforeEach(() => {
  calls.urls = [];
  resetCheckmkSiteParamSupport();
});

describe("checkmkFetch et Checkmk 2.5", () => {
  it("renvoie la requête sans site quand Checkmk refuse ce paramètre, puis ne l'envoie plus", async () => {
    const base = "http://cmk/monitoring/check_mk/api/1.0/objects/host/srv1/collections/services";
    const first = await checkmkFetch(`${base}?columns=state&site=monitoring`, { verifyTls: false });
    expect(first.status).toBe(200);
    expect(calls.urls).toHaveLength(2);
    expect(new URL(String(calls.urls[1])).searchParams.get("columns")).toBe("state");

    const second = await checkmkFetch(`${base}?site=monitoring`, { verifyTls: false });
    expect(second.status).toBe(200);
    expect(calls.urls).toHaveLength(3);
    expect(new URL(String(calls.urls[2])).searchParams.has("site")).toBe(false);
  });

  it("laisse passer les autres erreurs 400", async () => {
    const res = await checkmkFetch("http://cmk/api/1.0/version", { verifyTls: false });
    expect(res.status).toBe(200);
    expect(calls.urls).toHaveLength(1);
  });
});
