import { useAppFormatters } from "../../../hooks/useAppGeneralSettings";
import {
  DataView,
  Gauge,
  IntegrationEmptyState,
  KeyValueGrid,
  MainCell,
  Meter,
  Pill,
  Section,
  formatRelative,
  integrationDetailStyles as kit,
  rateTone,
  useIntegrationCopy,
} from "../../IntegrationDetail";
import { interpolate } from "../campaignI18n";
import { formatRate } from "../campaignModel";

const CA_STATE_TONE = {
  enabled: "good",
  enabledForReportingButNotEnforced: "warn",
  disabled: null,
};

const ENFORCEMENT_TONE = {
  securityDefaults: "good",
  conditionalAccess: "good",
  partial: "warn",
  none: "danger",
  unknown: null,
};

function Unavailable({ block, shared }) {
  return (
    <p className={kit.note}>
      {shared.postureErrors[block?.error] || shared.postureErrors.error}
      {block?.message ? <span className={kit.muted}> — {block.message}</span> : null}
    </p>
  );
}

function evolution(copy, before, now, format = (value) => value) {
  if (before == null || before === now) return null;
  return interpolate(copy.posture.evolution, { value: format(before) });
}

export default function CampaignPostureTab({ copy, shared, detail }) {
  const { formatDate } = useAppFormatters();
  const kitCopy = useIntegrationCopy();
  const posture = detail.posture;
  const summary = detail.postureSummary;
  const before = detail.startPostureSummary;
  const p = copy.posture;

  if (!posture || !summary) {
    return (
      <IntegrationEmptyState
        icon="mdi:shield-search"
        title={copy.tabs.posture}
        text={p.unavailable}
      />
    );
  }

  const policies = posture.conditionalAccess?.available
    ? posture.conditionalAccess.policies || []
    : [];
  const methods = posture.methodsPolicy?.available ? posture.methodsPolicy.methods || [] : [];
  const secureScore = posture.secureScore?.available ? posture.secureScore : null;
  const signIns = posture.signIns?.available ? posture.signIns : null;
  const yesNo = (value) => (value == null ? kitCopy.unknown : value ? p.on : p.off);

  const caColumns = [
    {
      key: "name",
      label: p.caColumns.name,
      sortValue: (row) => row.name.toLowerCase(),
      render: (row) => (
        <MainCell
          icon={row.blocksLegacyAuth ? "mdi:lan-disconnect" : "mdi:shield-lock-outline"}
          tone={
            row.state === "enabled" && (row.requiresMfa || row.blocksLegacyAuth) ? "good" : null
          }
          title={row.name}
          sub={row.blocksLegacyAuth ? p.caLegacy : row.strength || null}
        />
      ),
    },
    {
      key: "state",
      label: p.caColumns.state,
      sortValue: (row) => row.state,
      render: (row) => (
        <Pill tone={CA_STATE_TONE[row.state]}>{shared.caStates[row.state] || row.state}</Pill>
      ),
      className: kit.cellNowrap,
    },
    {
      key: "control",
      label: p.caColumns.control,
      sortValue: (row) => (row.requiresMfa ? 0 : row.block ? 1 : 2),
      render: (row) => (row.requiresMfa ? p.caMfa : row.block ? p.caBlock : p.caOther),
    },
    {
      key: "targets",
      label: p.caColumns.targets,
      sortValue: (row) => (row.allUsers ? 1e6 : row.userCount + row.groupCount + row.roleCount),
      render: (row) =>
        row.allUsers
          ? p.caAllUsers
          : [
              row.roleCount ? interpolate(p.caRoles, { count: row.roleCount }) : null,
              row.groupCount ? interpolate(p.caGroups, { count: row.groupCount }) : null,
              row.userCount ? interpolate(p.caUsers, { count: row.userCount }) : null,
            ]
              .filter(Boolean)
              .join(", ") || "—",
    },
    {
      key: "excluded",
      label: p.caColumns.excluded,
      sortValue: (row) => row.excludedCount,
      render: (row) => row.excludedCount || "—",
      className: kit.cellNowrap,
    },
  ];

  const legacyColumns = [
    {
      key: "account",
      label: p.legacyColumns.account,
      sortValue: (row) => row.upn.toLowerCase(),
      render: (row) => <MainCell icon="mdi:email-lock-outline" tone="warn" title={row.upn} />,
    },
    {
      key: "apps",
      label: p.legacyColumns.apps,
      sortValue: (row) => row.apps.join(),
      render: (row) => row.apps.join(", "),
    },
    {
      key: "count",
      label: p.legacyColumns.count,
      sortValue: (row) => row.count,
      defaultDirection: "desc",
      className: kit.cellNowrap,
    },
    {
      key: "last",
      label: p.legacyColumns.last,
      sortValue: (row) => row.last || "",
      render: (row) => (row.last ? formatRelative(row.last, kitCopy) : "—"),
      className: kit.cellNowrap,
    },
  ];

  return (
    <div className={kit.stack}>
      <div className={kit.grid2}>
        <Section title={p.enforcementTitle} icon="mdi:shield-check-outline">
          <div className={kit.stack}>
            <Pill tone={ENFORCEMENT_TONE[summary.enforcement]} icon="mdi:shield-outline">
              {shared.postureEnforcement[summary.enforcement]}
            </Pill>
            <KeyValueGrid
              min={170}
              items={[
                {
                  key: "license",
                  label: p.licence,
                  value: summary.license ? shared.licenseTiers[summary.license] : kitCopy.unknown,
                },
                {
                  key: "sd",
                  label: p.securityDefaults,
                  value: posture.securityDefaults?.available ? (
                    <>
                      {yesNo(summary.securityDefaults)}
                      {evolution(
                        copy,
                        before?.securityDefaults,
                        summary.securityDefaults,
                        yesNo,
                      ) ? (
                        <span className={kit.muted}>
                          {" "}
                          ·{" "}
                          {evolution(
                            copy,
                            before?.securityDefaults,
                            summary.securityDefaults,
                            yesNo,
                          )}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    shared.postureErrors[posture.securityDefaults?.error] || kitCopy.unknown
                  ),
                },
                {
                  key: "caMfa",
                  label: p.caTitle,
                  value: posture.conditionalAccess?.available
                    ? `${interpolate(p.caSummary, {
                        enabled: summary.caEnabled,
                        reportOnly: summary.caReportOnly,
                      })} · ${interpolate(p.caMfaAll, {
                        value: summary.caMfaAllUsers > 0 ? kitCopy.yes : kitCopy.no,
                      })}`
                    : shared.postureErrors[posture.conditionalAccess?.error] || kitCopy.unknown,
                },
                {
                  key: "legacy",
                  label: copy.overview.strategy.legacy,
                  value: summary.legacyAuthBlocked
                    ? copy.overview.strategy.legacyBlocked
                    : copy.overview.strategy.legacyAllowed,
                },
              ]}
            />
          </div>
        </Section>
        <Section title={p.signInsTitle} icon="mdi:login-variant">
          {signIns ? (
            <div className={kit.stack}>
              <Gauge
                value={signIns.mfaRate ?? 0}
                label={p.mfaSignIns}
                caption={interpolate(p.sampled, { count: signIns.sampled })}
                tone={rateTone(signIns.mfaRate ?? 0, 90, 60)}
              />
              {before?.mfaSignInRate != null ? (
                <p className={kit.note}>
                  {interpolate(p.evolution, { value: formatRate(before.mfaSignInRate) })}
                </p>
              ) : null}
            </div>
          ) : (
            <Unavailable block={posture.signIns} shared={shared} />
          )}
        </Section>
      </div>

      <Section title={p.caTitle} icon="mdi:shield-lock-outline" flush>
        {posture.conditionalAccess?.available ? (
          policies.length ? (
            <DataView
              columns={caColumns}
              rows={policies}
              rowKey={(row) => row.id}
              getSearchText={(row) => row.name}
              initialSort={{ key: "state", direction: "asc" }}
              emptyLabel={p.caEmpty}
            />
          ) : (
            <p className={kit.note}>{p.caEmpty}</p>
          )
        ) : (
          <Unavailable block={posture.conditionalAccess} shared={shared} />
        )}
      </Section>

      <div className={kit.grid2}>
        <Section title={p.methodsTitle} icon="mdi:key-chain-variant">
          {posture.methodsPolicy?.available ? (
            <div className={kit.stack}>
              <KeyValueGrid
                min={170}
                items={[
                  {
                    key: "nudge",
                    label: p.nudge,
                    value:
                      p.nudgeStates[posture.methodsPolicy.registrationCampaign?.state] ||
                      kitCopy.unknown,
                  },
                ]}
              />
              <div className={kit.cellPills}>
                {methods.map((method) => (
                  <Pill key={method.id} tone={method.state === "enabled" ? "good" : null}>
                    {p.policyMethods[method.id] || method.id} ·{" "}
                    {p.methodStates[method.state] || method.state}
                  </Pill>
                ))}
              </div>
            </div>
          ) : (
            <Unavailable block={posture.methodsPolicy} shared={shared} />
          )}
        </Section>
        <Section title={p.secureScoreTitle} icon="mdi:speedometer">
          {secureScore ? (
            <div className={kit.stack}>
              <Gauge
                value={summary.secureScore?.rate ?? 0}
                label={`${Math.round(secureScore.current)} / ${Math.round(secureScore.max)}`}
                caption={secureScore.date ? formatDate(secureScore.date) : null}
                tone={rateTone(summary.secureScore?.rate ?? 0, 70, 45)}
              />
              {before?.secureScore ? (
                <p className={kit.note}>
                  {interpolate(p.evolution, { value: formatRate(before.secureScore.rate) })}
                </p>
              ) : null}
              <div className={kit.stack}>
                {(secureScore.controls || [])
                  .filter((control) => control.max)
                  .sort((a, b) => b.max - b.score - (a.max - a.score))
                  .slice(0, 8)
                  .map((control) => (
                    <Meter
                      key={control.id}
                      label={control.title}
                      value={control.score}
                      max={control.max}
                      valueLabel={`${Math.round(control.score * 10) / 10} / ${control.max}`}
                      tone={
                        control.score >= control.max
                          ? "good"
                          : control.score > 0
                            ? "warn"
                            : "danger"
                      }
                    />
                  ))}
              </div>
            </div>
          ) : (
            <Unavailable block={posture.secureScore} shared={shared} />
          )}
        </Section>
      </div>

      <Section title={p.legacyUsersTitle} icon="mdi:email-lock-outline" flush>
        {signIns ? (
          signIns.legacyUsers?.length ? (
            <DataView
              columns={legacyColumns}
              rows={signIns.legacyUsers}
              rowKey={(row) => row.upn}
              getSearchText={(row) => `${row.upn} ${row.apps.join(" ")}`}
              initialSort={{ key: "count", direction: "desc" }}
            />
          ) : (
            <p className={kit.note}>{p.legacyUsersEmpty}</p>
          )
        ) : (
          <Unavailable block={posture.signIns} shared={shared} />
        )}
      </Section>

      {detail.sources ? (
        <Section title={p.sources} icon="mdi:database-search-outline">
          <KeyValueGrid
            min={200}
            items={[
              {
                key: "registration",
                label: copy.overview.methodsTitle,
                value: detail.sources.registration === "report" ? p.sourceReport : p.sourcePerUser,
              },
              {
                key: "signin",
                label: p.signInActivity,
                value: detail.sources.signInActivity ? p.available : p.notAvailable,
              },
            ]}
          />
        </Section>
      ) : null}
    </div>
  );
}
