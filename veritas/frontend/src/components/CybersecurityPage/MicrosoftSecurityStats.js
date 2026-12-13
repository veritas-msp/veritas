import { useState, useEffect, useCallback, useMemo } from "react";

import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { getCampaignStats } from "../../api/campaigns";
import { getClientMfaDetails } from "../../api/integrations/clientOffice365";
import MfaDetailsTable from "./MfaDetailsTable";
import SmartTooltip from "../SmartTooltip";
import API_BASE_URL from "../../config.js";
import styles from "./MicrosoftSecurityStats.module.css";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getCampaignDetailCopy, formatCampaignDetail } from "./campaignDetailI18n";
import { normalizeMfaList } from "../ServicePage/mfaDetailsUtils";
export default function MicrosoftSecurityStats({
  campaign,
  clientId,
  stats: propsStats,
  onCampaignUpdate,
  onStatsUpdate,
  refreshTrigger,
  isSyncing = false,
  compact = false,
  fill = false,
  kpisOnly = false,
  onOpenUsers = null,
  copy,
}) {
  const locale = useAppLocale();
  const localCopy = useMemo(() => getCampaignDetailCopy(locale), [locale]);
  const detailCopy = copy || localCopy;
  const mfaCopy = detailCopy.mfa;
  const [, setStats] = useState(propsStats || null);
  const [loading, setLoading] = useState(!propsStats);
  const [, setLastSyncDate] = useState(null);
  const [mfaUserData, setMfaUserData] = useState([]);
  const [, setMfaRefreshCallback] = useState(null);
  const [snapshotUsers, setSnapshotUsers] = useState([]);
  const [userFilter, setUserFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState(null);
  const [hideServiceAccounts, setHideServiceAccounts] = useState(true);
  const handleFilterChange = (filterType) => {
    setUserFilter(filterType);
    setMethodFilter(null);
  };
  const isLikelyServiceAccountFromMfaUser = (user) => {
    const name = (user.displayName || "").toString();
    const upn = (user.userPrincipalName || "").toString();
    const combined = `${name} ${upn}`.toLowerCase();
    const patterns = [
      /aad_/,
      /msol_/,
      /sync_/,
      /svc_/,
      /service_/,
      /\$@/,
      /_srv/,
      /_service/,
      /_sync/,
      /compte de service|service account|compte service/,
      /bot\./,
      /bot@/,
      /connector/,
      /automation/,
      /azure ad sync|ad sync|dirsync|aadconnect|dir sync/,
      /directory synchronization|synchronization service|on-premises/,
      /healthmailbox|systemmailbox|federatedemail/,
    ];
    return patterns.some((p) => p.test(combined));
  };
  const effectiveMfaUsers = useMemo(() => {
    if (!Array.isArray(mfaUserData)) return [];
    const allowedUpns = new Set(
      (Array.isArray(snapshotUsers) ? snapshotUsers : [])
        .map((u) => (u.userPrincipalName || u.email || "").toString().trim().toLowerCase())
        .filter(Boolean),
    );
    let scopedUsers = mfaUserData;
    if (allowedUpns.size > 0) {
      scopedUsers = mfaUserData.filter((u) => {
        const upn = (u.userPrincipalName || "").toString().trim().toLowerCase();
        return upn && allowedUpns.has(upn);
      });
    }
    if (!hideServiceAccounts) return scopedUsers;
    return scopedUsers.filter((u) => !isLikelyServiceAccountFromMfaUser(u));
  }, [mfaUserData, snapshotUsers, hideServiceAccounts]);
  const EMPTY_AGG_STATS = {
    user_count: 0,
    admin_count: 0,
    user_mfa_count: 0,
    admin_mfa_count: 0,
    user_mfa_percentage: 0,
    admin_mfa_percentage: 0,
    regular_user_count: 0,
    regular_user_mfa_count: 0,
    regular_user_mfa_percentage: 0,
    email_mfa_count: 0,
    software_mfa_count: 0,
    phone_mfa_count: 0,
    authenticator_mfa_count: 0,
  };
  const computeAggregatedStatsFromMfaUsers = (users) => {
    if (!Array.isArray(users) || users.length === 0) {
      return EMPTY_AGG_STATS;
    }
    const IGNORED_METHODS = new Set([
      "passwordauthenticationmethod",
      "windowshelloforbusinessauthenticationmethod",
    ]);
    const hasRealMfa = (user) => {
      const methods = user.mfaMethods || user.mfa_methods || [];
      if (!Array.isArray(methods)) return false;
      return methods.some((m) => !IGNORED_METHODS.has(m));
    };
    let userCount = 0;
    let adminCount = 0;
    let userMfaCount = 0;
    let adminMfaCount = 0;
    const methodCounts = {
      emailauthenticationmethod: 0,
      softwareoathauthenticationmethod: 0,
      phoneauthenticationmethod: 0,
      microsoftauthenticatorauthenticationmethod: 0,
    };
    users.forEach((user) => {
      userCount += 1;
      const isAdmin = user.is_admin === true;
      if (isAdmin) adminCount += 1;
      const hasMfa = hasRealMfa(user) || user.has_mfa === true;
      if (hasMfa) {
        userMfaCount += 1;
        if (isAdmin) {
          adminMfaCount += 1;
        }
      }
      const methods = user.mfaMethods || user.mfa_methods || [];
      if (Array.isArray(methods)) {
        methods.forEach((m) => {
          if (IGNORED_METHODS.has(m)) return;
          if (methodCounts.hasOwnProperty(m)) {
            methodCounts[m] += 1;
          }
        });
      }
    });
    const regularUserCount = userCount - adminCount;
    const regularUserMfaCount = userMfaCount - adminMfaCount;
    return {
      user_count: userCount,
      admin_count: adminCount,
      user_mfa_count: userMfaCount,
      admin_mfa_count: adminMfaCount,
      user_mfa_percentage: userCount > 0 ? Math.round((userMfaCount / userCount) * 100) : 0,
      admin_mfa_percentage: adminCount > 0 ? Math.round((adminMfaCount / adminCount) * 100) : 0,
      regular_user_count: regularUserCount,
      regular_user_mfa_count: regularUserMfaCount,
      regular_user_mfa_percentage:
        regularUserCount > 0 ? Math.round((regularUserMfaCount / regularUserCount) * 100) : 0,
      email_mfa_count: methodCounts.emailauthenticationmethod,
      software_mfa_count: methodCounts.softwareoathauthenticationmethod,
      phone_mfa_count: methodCounts.phoneauthenticationmethod,
      authenticator_mfa_count: methodCounts.microsoftauthenticatorauthenticationmethod,
    };
  };
  const currentStats = computeAggregatedStatsFromMfaUsers(effectiveMfaUsers);
  const segmentFilteredUsers = useMemo(() => {
    if (!Array.isArray(effectiveMfaUsers)) return [];
    if (userFilter === "all") return effectiveMfaUsers;
    if (userFilter === "admins") return effectiveMfaUsers.filter((u) => u.is_admin === true);
    if (userFilter === "users") return effectiveMfaUsers.filter((u) => u.is_admin !== true);
    return effectiveMfaUsers;
  }, [effectiveMfaUsers, userFilter]);
  const segmentStats = computeAggregatedStatsFromMfaUsers(segmentFilteredUsers);
  const mfaMethodStats = {
    emailauthenticationmethod: segmentStats.email_mfa_count || 0,
    softwareoathauthenticationmethod: segmentStats.software_mfa_count || 0,
    phoneauthenticationmethod: segmentStats.phone_mfa_count || 0,
    microsoftauthenticatorauthenticationmethod: segmentStats.authenticator_mfa_count || 0,
  };
  const getMethodDisplayInfo = (methodType) => {
    switch (methodType) {
      case "microsoftauthenticatorauthenticationmethod":
        return {
          name: mfaCopy.methodAuthenticator,
          icon: "mdi:cellphone",
        };
      case "phoneauthenticationmethod":
        return {
          name: mfaCopy.methodCalls,
          icon: "mdi:phone",
        };
      case "fido2authenticationmethod":
        return {
          name: "FIDO2",
          icon: "mdi:usb",
        };
      case "softwareoathauthenticationmethod":
        return {
          name: mfaCopy.methodSoftware,
          icon: "mdi:shield-key",
        };
      case "temporaryaccesspassauthenticationmethod":
        return {
          name: "TAP",
          icon: "mdi:timer-sand",
        };
      case "emailauthenticationmethod":
        return {
          name: mfaCopy.methodEmail,
          icon: "mdi:email-outline",
        };
      default:
        return {
          name: methodType
            .replace("authenticationmethod", "")
            .replace(/([A-Z])/g, " $1")
            .trim(),
          icon: "mdi:help-circle",
        };
    }
  };
  const handleSyncComplete = useCallback((refreshFn) => {
    setMfaRefreshCallback(() => refreshFn);
  }, []);
  const handleMfaUpdate = useCallback(() => {
    loadMfaUserData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadMfaUserData is recreated every render
  }, []);
  useEffect(() => {
    if (propsStats) {
      setStats(propsStats);
      setLoading(false);
    } else if (campaign && clientId) {
      loadStats();
    }
    if (clientId) {
      loadMfaUserData();
      loadSnapshotUsers();
    }
    if (campaign) {
      const storedSyncDate = localStorage.getItem(`campaign_${campaign.id}_last_sync`);
      if (storedSyncDate) {
        setLastSyncDate(new Date(storedSyncDate));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaders are recreated every render; run only when stats, campaign or clientId change
  }, [propsStats, campaign, clientId]);
  useEffect(() => {
    if (refreshTrigger != null && refreshTrigger > 0 && clientId) {
      loadMfaUserData();
      loadSnapshotUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when refreshTrigger changes
  }, [refreshTrigger]);
  const loadSnapshotUsers = async () => {
    if (!clientId) {
      setSnapshotUsers([]);
      return;
    }
    try {
      const [o365Resp, credResp] = await Promise.all([
        fetch(`${API_BASE_URL}/clients/${clientId}/o365`, {
          credentials: "include",
        }),
        fetch(`${API_BASE_URL}/client-office365/${clientId}`, {
          credentials: "include",
        }).catch(() => null),
      ]);
      if (!o365Resp.ok) {
        setSnapshotUsers([]);
        return;
      }
      const o365Result = await o365Resp.json();
      if (!o365Result?.success || !Array.isArray(o365Result.data) || o365Result.data.length === 0) {
        setSnapshotUsers([]);
        return;
      }
      let targetTenantId = null;
      if (credResp && credResp.ok) {
        const credResult = await credResp.json();
        targetTenantId = credResult?.credentials?.tenantId || null;
      }
      let tenantRecord = null;
      if (targetTenantId) {
        tenantRecord = o365Result.data.find(
          (t) => t?.data?.tenantId === targetTenantId || t?.item_key === targetTenantId,
        );
      }
      if (!tenantRecord) {
        tenantRecord = o365Result.data[0];
      }
      const users = tenantRecord?.data?.users;
      setSnapshotUsers(Array.isArray(users) ? users : []);
    } catch (error) {
      console.error("Error while loading des utilisateurs snapshot O365:", error);
      setSnapshotUsers([]);
    }
  };
  const loadMfaUserData = async () => {
    try {
      const result = await getClientMfaDetails(clientId);
      if (result.success && result.userMfaDetails) {
        setMfaUserData(normalizeMfaList(result.userMfaDetails));
      }
    } catch (error) {
      console.error("Error while loading des data MFA utilisateurs:", error);
    } finally {
    }
  };
  const loadStats = async () => {
    try {
      setLoading(true);
      const statsData = await getCampaignStats(clientId, campaign.id);
      setStats(statsData);
      if (onStatsUpdate) {
        onStatsUpdate(statsData);
      }
    } catch (error) {
      console.error("Error while loading des statistiques:", error);
      toast.error(mfaCopy.toastStatsError);
    } finally {
      setLoading(false);
    }
  };
  if (loading) {
    return (
      <div className={`${styles.loadingState} ${fill ? styles.fillRoot : ""}`.trim()}>
        <Icon icon="mdi:loading" className={styles.loadingIcon} />
        <p>{mfaCopy.loading}</p>
      </div>
    );
  }

  const segmentKpis = [
    {
      key: "all",
      filter: "all",
      icon: "mdi:account-multiple",
      label: mfaCopy.totalUsers,
      value: currentStats.user_count || 0,
      sub: formatCampaignDetail(mfaCopy.mfaLine, {
        count: currentStats.user_mfa_count || 0,
        rate: currentStats.user_mfa_percentage || 0,
      }),
      tooltip: mfaCopy.filterAll,
    },
    {
      key: "admins",
      filter: "admins",
      icon: "mdi:shield-account",
      label: mfaCopy.admin,
      value: currentStats.admin_count || 0,
      sub: formatCampaignDetail(mfaCopy.mfaLine, {
        count: currentStats.admin_mfa_count || 0,
        rate: currentStats.admin_mfa_percentage || 0,
      }),
      tooltip: mfaCopy.filterAdmins,
    },
    {
      key: "users",
      filter: "users",
      icon: "mdi:account-outline",
      label: mfaCopy.nonAdmin,
      value: currentStats.regular_user_count || 0,
      sub: formatCampaignDetail(mfaCopy.mfaLine, {
        count: currentStats.regular_user_mfa_count || 0,
        rate: currentStats.regular_user_mfa_percentage || 0,
      }),
      tooltip: mfaCopy.filterUsers,
    },
  ];

  const methodKpis = [
    ["phoneauthenticationmethod", mfaMethodStats.phoneauthenticationmethod, mfaCopy.methodCalls],
    ["emailauthenticationmethod", mfaMethodStats.emailauthenticationmethod, mfaCopy.methodEmail],
    [
      "microsoftauthenticatorauthenticationmethod",
      mfaMethodStats.microsoftauthenticatorauthenticationmethod,
      mfaCopy.methodAuthenticator,
    ],
    [
      "softwareoathauthenticationmethod",
      mfaMethodStats.softwareoathauthenticationmethod,
      mfaCopy.methodSoftware,
    ],
  ].filter(([, count]) => count !== undefined);

  return (
    <div
      className={`${styles.statsRoot} ${compact ? styles.statsRootCompact : ""} ${fill && !kpisOnly ? styles.fillRoot : ""} ${kpisOnly ? styles.statsRootKpisOnly : ""}`.trim()}
    >
      <div
        className={`${styles.currentStatsSection} ${compact ? styles.currentStatsSectionCompact : ""} ${kpisOnly ? styles.currentStatsSectionFill : ""}`.trim()}
      >
        <div className={styles.kpiBoard} role="list" aria-label={mfaCopy.totalUsers}>
          <div className={styles.kpiGroup} role="presentation">
            {segmentKpis.map((card) => (
              <div key={card.key} className={styles.kpiCell} role="listitem">
                <SmartTooltip as="div" className={styles.kpiTooltipWrap} content={card.tooltip}>
                  <button
                    type="button"
                    className={`${styles.ticketKpiCard} ${userFilter === card.filter ? styles.ticketKpiCardActive : ""} ${Number(card.value) > 0 ? styles.kpiLive : ""}`.trim()}
                    onClick={() => {
                      if (kpisOnly && typeof onOpenUsers === "function") {
                        onOpenUsers();
                        return;
                      }
                      handleFilterChange(card.filter);
                    }}
                  >
                    <span className={styles.kpiIconWrap} aria-hidden>
                      <Icon icon={card.icon} />
                    </span>
                    <span className={styles.kpiText}>
                      <span className={styles.kpiValue}>{card.value}</span>
                      <span className={styles.kpiLabel}>{card.label}</span>
                      <span className={styles.kpiSub}>{card.sub}</span>
                    </span>
                  </button>
                </SmartTooltip>
              </div>
            ))}
          </div>
          <div className={styles.kpiDivider} role="separator" aria-orientation="vertical" />
          <div className={styles.kpiGroup} role="presentation">
            {methodKpis.map(([methodType, count, label]) => {
              const methodInfo = getMethodDisplayInfo(methodType);
              const isActive = methodFilter === methodType;
              return (
                <div
                  key={methodType}
                  className={`${styles.kpiCell} ${styles.kpiCellMethod}`.trim()}
                  role="listitem"
                >
                  <SmartTooltip as="div" className={styles.kpiTooltipWrap} content={label}>
                    <button
                      type="button"
                      className={`${styles.ticketKpiCard} ${styles.ticketKpiCardMethod} ${isActive ? styles.ticketKpiCardActive : ""}`.trim()}
                      onClick={() => {
                        if (kpisOnly && typeof onOpenUsers === "function") {
                          onOpenUsers();
                          return;
                        }
                        setMethodFilter((prev) => (prev === methodType ? null : methodType));
                      }}
                    >
                      <span className={styles.kpiIconWrap} aria-hidden>
                        <Icon icon={methodInfo.icon} />
                      </span>
                      <span className={styles.kpiText}>
                        <span className={styles.kpiValue}>{count}</span>
                        <span className={styles.kpiLabel}>{label}</span>
                      </span>
                    </button>
                  </SmartTooltip>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {!kpisOnly ? (
        <div className={`${styles.tableSlot} ${fill ? styles.tableSlotFill : ""}`.trim()}>
          <MfaDetailsTable
            clientId={clientId}
            allowedUsers={snapshotUsers}
            showCard={false}
            fill={fill}
            compact={compact}
            userFilter={userFilter}
            methodFilter={methodFilter}
            onSyncComplete={handleSyncComplete}
            onUpdate={handleMfaUpdate}
            hideServiceAccounts={hideServiceAccounts}
            onHideServiceAccountsChange={setHideServiceAccounts}
            copy={detailCopy}
          />
        </div>
      ) : null}
    </div>
  );
}
