import { describe, expect, it } from "vitest";
import { fetchBulkLiveStatus } from "../routes/integrations/checkmk/bulkLiveStatus.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("lecture groupée Checkmk", () => {
  it("retire le filtre site refusé par Checkmk 2.5 et lit quand même les hôtes", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      const parsed = new URL(url);
      if (parsed.searchParams.has("site")) {
        return json(400, { title: "Bad Request", fields: { site: ["Unknown field."] } });
      }
      if (parsed.pathname.endsWith("/host/collections/all")) {
        return json(200, { value: [{ extensions: { name: "srv1", state: 0 } }] });
      }
      return json(200, {
        value: [{ extensions: { host_name: "srv1", description: "CPU load", state: 0 } }],
      });
    };
    const result = await fetchBulkLiveStatus({
      apiUrl: "http://cmk/monitoring/check_mk/api/1.0",
      authHeader: "Bearer x y",
      hostNames: ["srv1"],
      site: "monitoring",
      fetchImpl: fetchImpl as never,
    });
    expect(result.hosts.has("srv1")).toBe(true);
    expect(result.missing.size).toBe(0);
    expect(urls.filter((u) => new URL(u).searchParams.has("site"))).toHaveLength(2);
  });
});
