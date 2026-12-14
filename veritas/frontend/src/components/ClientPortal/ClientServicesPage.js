import { useMemo } from "react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import ClientServicesDetailView from "./ClientServicesDetailView";
import { getClientPortalCopy } from "./clientPortalI18n";
import { usePortalDashboard } from "./usePortalDashboard";
import { PortalPage, PortalState } from "./kit/PortalKit";

/** Antivirus et antispam ont leur propre page (Cybersécurité). */
const SECURITY_TYPES = new Set(["antivirus", "antispam"]);

export default function ClientServicesPage() {
  const { dashboard: rawData, scopedDashboard, loading, error } = usePortalDashboard();
  const data = scopedDashboard || rawData;
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.services;

  const groups = useMemo(
    () =>
      (data?.cloudServices || []).filter(
        (group) => group?.items?.length > 0 && !SECURITY_TYPES.has(group.type),
      ),
    [data?.cloudServices],
  );
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  const header = { icon: "mdi:cloud-outline", title: t.pageTitle };

  if (loading && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="loading" text={copy.common.loading} />
      </PortalPage>
    );
  }
  if (error && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="error" title={copy.layout.loadError} />
      </PortalPage>
    );
  }
  if (!data) return null;

  return (
    <PortalPage {...header} subtitle={count ? copy.formatServiceCount(count) : undefined}>
      {groups.length ? (
        <ClientServicesDetailView cloudServices={groups} />
      ) : (
        <PortalState
          kind="empty"
          icon="mdi:cloud-off-outline"
          title={t.emptyTitle}
          text={t.emptyDesc}
        />
      )}
    </PortalPage>
  );
}
