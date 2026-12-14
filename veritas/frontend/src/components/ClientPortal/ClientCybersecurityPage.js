import { useMemo } from "react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getClientPortalCopy } from "./clientPortalI18n";
import { usePortalDashboard } from "./usePortalDashboard";
import ClientCybersecurityDetailView from "./ClientCybersecurityDetailView";
import { PortalPage, PortalState } from "./kit/PortalKit";

function itemsOfType(cloudServices, type) {
  return (cloudServices || []).find((entry) => entry.type === type)?.items || [];
}

export default function ClientCybersecurityPage() {
  const { dashboard: rawData, scopedDashboard, loading, error } = usePortalDashboard();
  const data = scopedDashboard || rawData;
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.cybersecurity;

  const antivirusItems = useMemo(
    () => itemsOfType(data?.cloudServices, "antivirus"),
    [data?.cloudServices],
  );
  const antispamItems = useMemo(
    () => itemsOfType(data?.cloudServices, "antispam"),
    [data?.cloudServices],
  );
  const count = antivirusItems.length + antispamItems.length;
  const header = { icon: "mdi:shield-lock-outline", title: t.pageTitle };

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
      {count ? (
        <ClientCybersecurityDetailView
          antivirusItems={antivirusItems}
          antispamItems={antispamItems}
          copy={t}
          formatDate={copy.formatPortalDate}
        />
      ) : (
        <PortalState
          kind="empty"
          icon="mdi:shield-off-outline"
          title={t.emptyTitle}
          text={t.emptyDesc}
        />
      )}
    </PortalPage>
  );
}
