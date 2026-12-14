import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  alertSourceSearchText,
  describeAlertSource,
  resolveAlertSource,
} from "./supervisionAlertProvenance";

vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));

const { default: SupervisionAlertSource, SupervisionAlertSourceGroup } =
  await import("./SupervisionAlertSource");

afterEach(cleanup);

describe("resolveAlertSource", () => {
  it.each([
    ["mk:12:eq:cpu", "checkmk", "sync"],
    ["pve:3:vm:101", "proxmox", "sync"],
    ["bd:12:ep:av", "bitdefender", "api"],
    ["hycu:12:job:backup", "hycu", "api"],
    ["unifi:12:dev:offline", "unifi", "api"],
    ["mib:12:org:down", "mailinblack", "api"],
    ["ovh:12:dom:expiry", "ovh", "api"],
    ["life:12:eq:battery-expired", "veritas", "inventory"],
    ["rmm-1234", "veritas", "agent"],
    ["test:demo:1765700000000", "veritas", "test"],
  ])("reads %s as %s by %s", (queueItemId, tool, channel) => {
    expect(resolveAlertSource({ queueItemId })).toEqual({ tool, channel });
  });

  it("uses the channel the server noted (Checkmk webhook)", () => {
    expect(
      resolveAlertSource({
        queueItemId: "mk:1:eq:cpu",
        alertState: { meta: { channel: "webhook" } },
      }),
    ).toEqual({ tool: "checkmk", channel: "webhook" });
    // Une valeur inconnue ne remplace pas le canal de l'outil.
    expect(resolveAlertSource({ queueItemId: "mk:1", meta: { channel: "fax" } }).channel).toBe(
      "sync",
    );
  });

  it("names the virtualisation provider", () => {
    expect(resolveAlertSource({ queueItemId: "virt:4:eq:cpu", meta: { source: "aws" } })).toEqual({
      tool: "aws",
      channel: "sync",
    });
    expect(resolveAlertSource({ queueItemId: "virt:4:eq:cpu", meta: {} }).tool).toBe("hyperv");
  });

  it("falls back to Veritas", () => {
    expect(resolveAlertSource({ queueItemId: "device-212:abc" })).toEqual({
      tool: "veritas",
      channel: null,
    });
    expect(resolveAlertSource({ queueItemId: "x", domain: "rmm" })).toEqual({
      tool: "veritas",
      channel: "agent",
    });
  });
});

describe("describeAlertSource", () => {
  it("labels the tool and the channel in the user's language", () => {
    const fr = describeAlertSource({ queueItemId: "bd:1:ep:av" }, "fr");
    expect(fr.toolName).toBe("Bitdefender");
    expect(fr.channelLabel).toBe("API");
    expect(fr.hint).toContain("Bitdefender");
    expect(describeAlertSource({ queueItemId: "pve:1:vm:1" }, "en").channelLabel).toBe("Sync");
  });

  it("is searchable in every language", () => {
    const text = alertSourceSearchText({ queueItemId: "mk:1", meta: { channel: "sync" } });
    expect(text).toContain("checkmk");
    expect(text).toContain("Synchronisation");
    expect(text).toContain("Sync");
  });
});

describe("SupervisionAlertSource", () => {
  it("shows the tool and how the alert arrived", () => {
    const { container } = render(
      <SupervisionAlertSource alert={{ queueItemId: "mk:1", meta: { channel: "webhook" } }} />,
    );
    expect(screen.getAllByText("Checkmk").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Webhook").length).toBeGreaterThan(0);
    expect(container.querySelector("[data-source-tool='checkmk']")).toBeTruthy();
    expect(container.querySelector("[data-source-channel='webhook']")).toBeTruthy();
  });

  it("stacks the logos of a group fed by several tools", () => {
    const { container } = render(
      <SupervisionAlertSourceGroup
        alerts={[{ queueItemId: "mk:1" }, { queueItemId: "life:1:eq:warranty-soon" }]}
      />,
    );
    expect(container.querySelectorAll("[data-source-tool]").length).toBe(0);
    expect(container.textContent).toContain("Checkmk");
    expect(container.textContent).toContain("Veritas");
  });

  it("shows a single source for a group fed by one tool", () => {
    const { container } = render(
      <SupervisionAlertSourceGroup
        alerts={[{ queueItemId: "bd:1:a" }, { queueItemId: "bd:1:b" }]}
      />,
    );
    expect(container.querySelector("[data-source-tool='bitdefender']")).toBeTruthy();
  });
});
