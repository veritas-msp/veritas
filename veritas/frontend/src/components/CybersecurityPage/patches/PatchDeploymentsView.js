import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  cancelPatchDeployment,
  fetchPatchDeployment,
  resumePatchDeployment,
  retryPatchDeployment,
} from "../../../api/cyber/patches";
import { UiKitCrmListToolbar, UiKitEmptyState, UiKitScrollFadeShell } from "../../UiKit";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import { ActionButton } from "../../shared/DetailActionBar/DetailActionBar";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import msp from "../AntivirusMspDashboard.module.css";
import s from "./Patches.module.css";
import { fmt } from "./patchesI18n";
import {
  DEPLOYMENT_TONE,
  TARGET_TONE,
  contentLabel,
  parsePausedReason,
  rebootLabel,
  targetDetailLabel,
  wavesLabel,
} from "./patchUtils";
import { Chip, PatchPagination, useFittedPageSize, usePaged } from "./patchTableKit";

const ACTIVE = new Set(["scheduled", "running", "paused"]);
const DETAIL_POLL_MS = 10_000;

function ProgressBar({ copy, counts }) {
  const total = counts?.total || 0;
  const good = (counts?.succeeded || 0) + (counts?.not_needed || 0);
  const bad = (counts?.failed || 0) + (counts?.partial || 0);
  const warn = (counts?.offline || 0) + (counts?.skipped || 0) + (counts?.cancelled || 0);
  const pct = (n) => (total ? `${(n / total) * 100}%` : "0%");
  return (
    <div className={s.progress}>
      <div className={s.progressTrack} aria-hidden>
        <span className={s.progressGood} style={{ width: pct(good) }} />
        <span className={s.progressBad} style={{ width: pct(bad) }} />
        <span className={s.progressWarn} style={{ width: pct(warn) }} />
      </div>
      <span className={s.progressText}>
        {fmt(copy.deployments.progress, { done: counts?.done || 0, total })}
      </span>
    </div>
  );
}

function ResultSummary({ copy, counts }) {
  const parts = [];
  const ok = counts?.succeeded || 0;
  const failed = (counts?.failed || 0) + (counts?.partial || 0);
  if (ok) parts.push(fmt(copy.deployments.succeeded, { n: ok }));
  if (counts?.not_needed) parts.push(fmt(copy.deployments.notNeeded, { n: counts.not_needed }));
  if (failed) parts.push(fmt(copy.deployments.failed, { n: failed }));
  if (counts?.offline) parts.push(fmt(copy.deployments.offline, { n: counts.offline }));
  return <span className={s.cellSub}>{parts.join(" · ") || "—"}</span>;
}

export default function PatchDeploymentsView({
  copy,
  deployments,
  loading,
  canAct,
  openId,
  onOpen,
  onCreate,
  onChanged,
  onOpenEquipment,
  formatDateTime,
}) {
  if (openId) {
    return (
      <PatchDeploymentDetail
        copy={copy}
        id={openId}
        canAct={canAct}
        onBack={() => onOpen(null)}
        onChanged={onChanged}
        onOpenEquipment={onOpenEquipment}
        formatDateTime={formatDateTime}
      />
    );
  }
  return (
    <PatchDeploymentList
      copy={copy}
      deployments={deployments}
      loading={loading}
      canAct={canAct}
      onOpen={onOpen}
      onCreate={onCreate}
      formatDateTime={formatDateTime}
    />
  );
}

function PatchDeploymentList({
  copy,
  deployments,
  loading,
  canAct,
  onOpen,
  onCreate,
  formatDateTime,
}) {
  const [search, setSearch] = useState("");
  const fitRef = useRef(null);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return deployments;
    return deployments.filter((d) =>
      [d.name, d.createdByName, contentLabel(copy, d.content)].join(" ").toLowerCase().includes(q),
    );
  }, [deployments, search, copy]);
  const pageSize = useFittedPageSize(fitRef, [rows.length > 0, loading]);
  const { page, totalPages, setPage, pageRows } = usePaged(rows, pageSize, search);

  return (
    <div className={layout.panelCard}>
      <UiKitCrmListToolbar
        searchVariant="embedded"
        searchValue={search}
        onSearchChange={setSearch}
        onSearchClear={() => setSearch("")}
        searchPlaceholder={copy.search.deployments}
        searchAriaLabel={copy.search.deployments}
        clearSearchLabel={copy.search.clear}
        createAction={
          canAct
            ? {
                label: copy.deployments.create,
                icon: "mdi:rocket-launch-outline",
                onClick: onCreate,
              }
            : null
        }
      />
      {!loading && rows.length === 0 ? (
        <div className={layout.emptyStateInCard}>
          <UiKitEmptyState
            bare
            icon={deployments.length ? "mdi:magnify" : "mdi:rocket-launch-outline"}
            title={deployments.length ? copy.empty.noResultsTitle : copy.empty.deploymentsTitle}
            text={deployments.length ? copy.empty.noResultsText : copy.empty.deploymentsText}
          />
        </div>
      ) : (
        <>
          <div className={s.fitBox} ref={fitRef}>
            <UiKitScrollFadeShell
              className={`${layout.dataTableWrap} ${msp.tableScroll}`}
              deps={[pageRows.length, page]}
            >
              <table className={`${msp.table} ${s.fitTable}`} aria-busy={loading || undefined}>
                <colgroup>
                  <col style={{ width: "23%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "17%" }} />
                  <col style={{ width: "18%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: 40 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{copy.deployments.colName}</th>
                    <th>{copy.deployments.colStatus}</th>
                    <th>{copy.deployments.colProgress}</th>
                    <th>{copy.deployments.colResult}</th>
                    <th>{copy.deployments.colContent}</th>
                    <th>{copy.deployments.colStart}</th>
                    <th aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((d) => (
                    <tr
                      key={d.id}
                      className={`${msp.tableRow} ${s.rowClickable}`}
                      onClick={() => onOpen(d.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpen(d.id);
                        }
                      }}
                      tabIndex={0}
                    >
                      <td>
                        <div className={s.cellStack}>
                          <span className={s.cellMain}>{d.name}</span>
                          <span className={s.cellSub}>{d.createdByName || "—"}</span>
                        </div>
                      </td>
                      <td>
                        <Chip styles={msp} tone={DEPLOYMENT_TONE[d.status]}>
                          {copy.deploymentStatus[d.status] || d.status}
                        </Chip>
                      </td>
                      <td>
                        <ProgressBar copy={copy} counts={d.counts} />
                      </td>
                      <td>
                        <ResultSummary copy={copy} counts={d.counts} />
                      </td>
                      <td>
                        <div className={s.cellStack}>
                          <span className={s.cellMain}>{contentLabel(copy, d.content)}</span>
                          <span className={s.cellSub}>{rebootLabel(copy, d)}</span>
                        </div>
                      </td>
                      <td>
                        <span className={s.cellMain}>{formatDateTime(d.startAt)}</span>
                      </td>
                      <td className={s.actionsCell}>
                        <Icon icon="mdi:chevron-right" className={msp.rowOpenChevron} aria-hidden />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </UiKitScrollFadeShell>
          </div>
          <PatchPagination
            copy={copy}
            page={page}
            totalPages={totalPages}
            summary={fmt(copy.counts.deployments, { n: rows.length })}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

function PatchDeploymentDetail({
  copy,
  id,
  canAct,
  onBack,
  onChanged,
  onOpenEquipment,
  formatDateTime,
}) {
  const [deployment, setDeployment] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const fitRef = useRef(null);

  const load = useCallback(
    async (signal) => {
      try {
        const data = await fetchPatchDeployment(id, signal);
        setDeployment(data);
        setError(null);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setError(err?.message || copy.toasts.loadError);
      }
    },
    [id, copy.toasts.loadError],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const active = deployment ? ACTIVE.has(deployment.status) : false;
  const hasActiveTargets = (deployment?.targets || []).some((t) =>
    ["pending", "queued", "running"].includes(t.status),
  );
  useEffect(() => {
    if (!active && !hasActiveTargets) return undefined;
    const timer = setInterval(() => load(), DETAIL_POLL_MS);
    return () => clearInterval(timer);
  }, [active, hasActiveTargets, load]);

  const targets = deployment?.targets || [];
  const pageSize = useFittedPageSize(fitRef, [targets.length > 0]);
  const { page, totalPages, setPage, pageRows } = usePaged(targets, pageSize, id);

  const run = async (action, successMessage) => {
    setBusy(true);
    try {
      const result = await action(id);
      toast.success(typeof successMessage === "function" ? successMessage(result) : successMessage);
      await load();
      onChanged();
    } catch (err) {
      toast.error(err?.message || copy.toasts.actionError);
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  };

  const counts = deployment?.counts || {};
  const failures = (counts.failed || 0) + (counts.partial || 0) + (counts.offline || 0);
  const paused = parsePausedReason(deployment?.pausedReason);
  const multiWave = (deployment?.waves || []).length > 1;

  return (
    <div className={layout.panelCard}>
      <div className={s.detail}>
        <div className={s.detailHead}>
          <button type="button" className={s.btn} onClick={onBack}>
            <Icon icon="mdi:arrow-left" aria-hidden />
            {copy.deployments.back}
          </button>
          {deployment ? (
            <>
              <h2 className={s.detailTitle}>{deployment.name}</h2>
              <Chip styles={msp} tone={DEPLOYMENT_TONE[deployment.status]}>
                {copy.deploymentStatus[deployment.status] || deployment.status}
              </Chip>
              {multiWave && deployment.status === "running" ? (
                <span className={s.cellSub}>
                  {fmt(copy.deployments.currentWave, { n: deployment.currentWave })}
                </span>
              ) : null}
            </>
          ) : null}
          <div className={s.detailActions}>
            <ActionButton
              animId="rmm"
              icon="mdi:refresh"
              label={copy.deployments.refresh}
              onClick={() => load()}
              loading={busy}
            />
            {canAct && deployment?.status === "paused" ? (
              <button
                type="button"
                className={`${s.btn} ${s.btnPrimary}`}
                disabled={busy}
                onClick={() => run(resumePatchDeployment, copy.toasts.resumed)}
              >
                <Icon icon="mdi:play" aria-hidden />
                {copy.deployments.resume}
              </button>
            ) : null}
            {canAct && deployment && deployment.status !== "cancelled" && failures > 0 ? (
              <button
                type="button"
                className={s.btn}
                disabled={busy}
                onClick={() =>
                  run(retryPatchDeployment, (r) => fmt(copy.toasts.retried, { n: r?.result ?? 0 }))
                }
              >
                <Icon icon="mdi:restart" aria-hidden />
                {copy.deployments.retry}
              </button>
            ) : null}
            {canAct && active ? (
              <button
                type="button"
                className={`${s.btn} ${s.btnDanger}`}
                disabled={busy}
                onClick={() => setConfirmCancel(true)}
              >
                <Icon icon="mdi:cancel" aria-hidden />
                {copy.deployments.cancel}
              </button>
            ) : null}
          </div>
        </div>

        {error ? <p className={s.formError}>{error}</p> : null}

        {deployment ? (
          <>
            {deployment.status === "paused" && paused ? (
              <div className={s.banner}>
                <Icon icon="mdi:pause-circle-outline" aria-hidden />
                <span>{fmt(copy.deployments.paused, { n: paused.failures })}</span>
              </div>
            ) : null}
            <div className={s.infoGrid}>
              <div>
                <span className={s.infoLabel}>{copy.deployments.infoContent}</span>
                <span className={s.infoValue}>{contentLabel(copy, deployment.content)}</span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.infoStart}</span>
                <span className={s.infoValue}>{formatDateTime(deployment.startAt)}</span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.infoWaves}</span>
                <span className={s.infoValue}>{wavesLabel(copy, deployment)}</span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.infoReboot}</span>
                <span className={s.infoValue}>{rebootLabel(copy, deployment)}</span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.infoExpiry}</span>
                <span className={s.infoValue}>
                  {fmt(copy.deployments.expiry, { h: deployment.jobExpiryHours })}
                </span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.colAuthor}</span>
                <span className={s.infoValue}>
                  {deployment.cancelledByName
                    ? fmt(copy.deployments.cancelledBy, { name: deployment.cancelledByName })
                    : deployment.createdByName || "—"}
                </span>
              </div>
              <div>
                <span className={s.infoLabel}>{copy.deployments.colProgress}</span>
                <ProgressBar copy={copy} counts={counts} />
              </div>
            </div>
            <div className={s.fitBox} ref={fitRef}>
              <UiKitScrollFadeShell
                className={`${layout.dataTableWrap} ${msp.tableScroll}`}
                deps={[pageRows.length, page]}
              >
                <table className={`${msp.table} ${s.fitTable}`}>
                  <colgroup>
                    <col style={{ width: "20%" }} />
                    <col style={{ width: "16%" }} />
                    {multiWave ? <col style={{ width: "9%" }} /> : null}
                    <col style={{ width: "12%" }} />
                    <col style={{ width: multiWave ? "28%" : "37%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: 52 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{copy.devices.colDevice}</th>
                      <th>{copy.devices.colCompany}</th>
                      {multiWave ? <th>{copy.deployments.colWave}</th> : null}
                      <th>{copy.deployments.colStatus}</th>
                      <th>{copy.deployments.colDetail}</th>
                      <th>{copy.deployments.colFinished}</th>
                      <th aria-hidden />
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((t) => (
                      <TargetRow
                        key={t.id}
                        copy={copy}
                        target={t}
                        multiWave={multiWave}
                        onOpenEquipment={onOpenEquipment}
                        formatDateTime={formatDateTime}
                      />
                    ))}
                  </tbody>
                </table>
              </UiKitScrollFadeShell>
            </div>
            <PatchPagination
              copy={copy}
              page={page}
              totalPages={totalPages}
              summary={fmt(copy.counts.targets, { n: targets.length })}
              onPage={setPage}
            />
          </>
        ) : null}
      </div>
      <ConfirmModal
        open={confirmCancel}
        variant="danger"
        title={copy.deployments.confirmCancelTitle}
        message={copy.deployments.confirmCancelText}
        confirmLabel={copy.deployments.cancel}
        loading={busy}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => run(cancelPatchDeployment, copy.toasts.cancelled)}
      />
    </div>
  );
}

function TargetRow({ copy, target: t, multiWave, onOpenEquipment, formatDateTime }) {
  const details = [];
  if (t.detail) details.push(targetDetailLabel(copy, t.detail));
  if (t.installed) details.push(fmt(copy.deployments.installed, { n: t.installed }));
  if (t.failedCount) details.push(fmt(copy.deployments.failedUpdates, { n: t.failedCount }));
  if (t.rebootJobId) details.push(copy.deployments.rebootSent);
  else if (t.rebootDueAt)
    details.push(fmt(copy.deployments.rebootAt, { date: formatDateTime(t.rebootDueAt) }));
  else if (t.rebootRequired) details.push(copy.deployments.rebootRequired);
  return (
    <tr className={msp.tableRow}>
      <td>
        <span className={s.cellMain}>{t.name || "—"}</span>
      </td>
      <td>
        <span className={s.cellMain}>{t.clientName || "—"}</span>
      </td>
      {multiWave ? (
        <td>
          <span className={s.cellMain}>
            {t.wave === 1 ? copy.deployments.pilot : fmt(copy.deployments.wave, { n: t.wave })}
          </span>
        </td>
      ) : null}
      <td>
        <Chip styles={msp} tone={TARGET_TONE[t.status]}>
          {copy.targetStatus[t.status] || t.status}
        </Chip>
      </td>
      <td>
        <span className={s.cellSub} title={details.join(" · ")}>
          {details.join(" · ") || "—"}
        </span>
      </td>
      <td>
        <span className={s.cellMain}>{t.finishedAt ? formatDateTime(t.finishedAt) : "—"}</span>
      </td>
      <td className={s.actionsCell}>
        <button
          type="button"
          className={s.iconAction}
          onClick={() =>
            onOpenEquipment({
              family: t.family,
              id: t.equipmentId,
              name: t.name,
              clientId: t.clientId,
              clientName: t.clientName,
            })
          }
          aria-label={`${copy.devices.openDevice} — ${t.name}`}
          title={copy.devices.openDevice}
        >
          <Icon icon="mdi:open-in-new" aria-hidden />
        </button>
      </td>
    </tr>
  );
}
