import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { VERITAS_VERSION } from "../../constants/version";
import { PATCH_NOTES } from "../../constants/patchNotes";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { checkForUpdates, getUpdaterStatus, startUpdate } from "../../api/platform/updater";
import { publishUpdaterState } from "../../hooks/useUpdateAvailable";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import account from "../Misc/AccountPage/AccountPage.module.css";
import MspPageHero from "../Misc/MspPageHero/MspPageHero";
import mspStyles from "../CybersecurityPage/CybersecuritePage.module.css";
import { Btn, ConfirmModal } from "../AdminPage/AdminUi";
import { getUpdatePageCopy } from "./updatePageI18n";
import styles from "./UpdatePage.module.css";

const UPDATE_STEPS = ["fetch", "pull", "build", "restart", "done"];
const FAST_POLL_MS = 2500;
const SLOW_POLL_MS = 60_000;
const MAX_LISTED_CHANGES = 30;
const INSTALL_COMMANDS = "git pull\ndocker compose up -d --build";

function formatDateTime(value, locale) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(locale || undefined, { dateStyle: "medium", timeStyle: "short" });
}

const shortCommit = (commit) => (commit ? String(commit).slice(0, 7) : "");
const fill = (text, value, token = "{count}") => String(text).replace(token, String(value));

/** "2026-12-12" (patch notes) or an ISO timestamp (git) → localized day. */
function formatDay(value, locale) {
  if (!value) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(locale || undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function CommitRef({ commit, href }) {
  if (!commit) return null;
  const label = <code className={styles.commitRef}>{shortCommit(commit)}</code>;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={styles.commitLink}>
      {label}
    </a>
  ) : (
    label
  );
}

function ReleaseList({ releases, locale, t }) {
  return (
    <div className={styles.releases}>
      {releases.map((entry) => (
        <article key={entry.version} className={styles.release}>
          <header className={styles.releaseHeader}>
            <h3 className={styles.releaseVersion}>v{entry.version}</h3>
            {entry.date ? (
              <time className={styles.meta} dateTime={entry.date}>
                {formatDay(entry.date, locale)}
              </time>
            ) : null}
          </header>
          {entry.highlights?.length ? (
            <ul className={styles.highlights}>
              {entry.highlights.map((item, index) => (
                <li key={`${entry.version}-${index}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.hint}>{t.noNotes}</p>
          )}
        </article>
      ))}
    </div>
  );
}

function StepList({ status, t }) {
  const current = status?.step || "";
  const failed = status?.state === "error";
  const currentIndex = UPDATE_STEPS.indexOf(current);
  return (
    <ol className={styles.steps}>
      {UPDATE_STEPS.map((step, index) => {
        let state = "pending";
        if (status?.state === "success" || index < currentIndex) state = "done";
        else if (index === currentIndex) state = failed ? "error" : "active";
        const icon =
          state === "done"
            ? "mdi:check-circle"
            : state === "error"
              ? "mdi:close-circle"
              : state === "active"
                ? "mdi:loading"
                : "mdi:circle-outline";
        return (
          <li key={step} className={`${styles.step} ${styles[`step_${state}`]}`}>
            <Icon
              icon={icon}
              className={state === "active" ? styles.spin : undefined}
              aria-hidden
            />
            <span>{t.steps[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function UnavailablePanel({ t }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_COMMANDS);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard refused: the commands stay visible */
    }
  };
  return (
    <section className={account.sectionPanel}>
      <div className={account.sectionHeader}>
        <h2 className={account.sectionTitle}>
          <Icon icon="mdi:package-variant-closed-remove" aria-hidden /> {t.unavailableTitle}
        </h2>
        <p className={account.sectionDesc}>{t.unavailableText}</p>
      </div>
      <div className={account.sectionBody}>
        <div className={styles.commandBox}>
          <pre className={styles.command}>{INSTALL_COMMANDS}</pre>
          <Btn
            variant="secondary"
            size="sm"
            icon={copied ? "mdi:check" : "mdi:content-copy"}
            onClick={copy}
          >
            {copied ? t.copied : t.copy}
          </Btn>
        </div>
        <p className={styles.hint}>{t.unavailableNote}</p>
      </div>
    </section>
  );
}

/**
 * @param onNavigate inside the administration: opens another of its pages by key
 * @param onOpenPage from the account menu: opens an application page (here, the administration)
 */
export default function UpdatePage({ onNavigate, onOpenPage } = {}) {
  const locale = useAppLocale();
  const t = useMemo(() => getUpdatePageCopy(locale), [locale]);
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** Set while an update this page started (or saw running) is not finished yet. */
  const [followingUpdate, setFollowingUpdate] = useState(false);
  const pendingCheckRef = useRef(false);
  const logRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const next = await getUpdaterStatus();
      setState(next);
      publishUpdaterState(next);
      setUnreachable(false);
      return next;
    } catch (err) {
      // While the backend restarts the request fails: keep the last known state.
      if (err?.status === 401 || err?.status === 403) setUnreachable(false);
      else setUnreachable(true);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const busy = Boolean(state?.busy) || sending;
  const running = state?.status?.state === "updating" || state?.pending?.action === "update";

  useEffect(() => {
    if (running) setFollowingUpdate(true);
  }, [running]);

  // Poll fast while something runs (or while the server restarts), slowly otherwise.
  const fastPoll = busy || followingUpdate;
  useEffect(() => {
    let cancelled = false;
    let timer;
    const tick = async () => {
      const next = await refresh();
      if (cancelled) return;
      if (next && !next.busy) {
        if (pendingCheckRef.current) {
          pendingCheckRef.current = false;
          if (next.status?.state === "error") toast.error(next.status.error || t.requestError);
          else toast.success(t.checkDone);
        }
        if (next.status?.state !== "updating") setFollowingUpdate(false);
      }
      timer = setTimeout(tick, fastPoll ? FAST_POLL_MS : SLOW_POLL_MS);
    };
    timer = setTimeout(tick, fastPoll ? FAST_POLL_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refresh, fastPoll, t]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state?.log]);

  const runAction = async (action) => {
    setSending(true);
    try {
      const res = action === "update" ? await startUpdate() : await checkForUpdates();
      if (res?.state) setState((prev) => ({ ...prev, ...res.state, log: prev?.log ?? null }));
      if (action === "update") {
        setFollowingUpdate(true);
        toast.info(t.started);
      } else {
        pendingCheckRef.current = true;
      }
      await refresh();
    } catch (err) {
      toast.error(err?.message || t.requestError);
    } finally {
      setSending(false);
      setConfirmOpen(false);
    }
  };

  // Same permission as this page (admin_panel.maintenance): whoever sees it can open the banner.
  const canOpenMaintenance = Boolean(onNavigate || onOpenPage);
  const openMaintenance = () => {
    if (onNavigate) onNavigate("maintenance");
    else onOpenPage?.("Admin", { tab: "maintenance" });
  };

  const info = state?.info;
  const status = state?.status;
  const installedVersion = info?.current?.version || VERITAS_VERSION;
  const remoteVersion = info?.remote?.version || null;
  const behind = Number(info?.behind) || 0;
  const ahead = Number(info?.ahead) || 0;
  const commits = Array.isArray(info?.commits) ? info.commits : [];
  const dirtyFiles = Array.isArray(info?.dirtyFiles) ? info.dirtyFiles : [];
  const showProgress = status?.action === "update" || running;
  // The browser still runs the old bundle once the server has the new version.
  const needsReload =
    status?.state === "success" &&
    info?.current?.version &&
    info.current.version !== VERITAS_VERSION;
  const checking = status?.state === "checking" || state?.pending?.action === "check";

  // Release notes (patchNotes.js on GitHub) of the versions the update brings.
  const upcoming = Array.isArray(state?.releases?.upcoming) ? state.releases.upcoming : [];
  const latestRelease = state?.releases?.latest || null;
  const installedNote = PATCH_NOTES.find((n) => n.version === installedVersion) || null;
  const installedDate = installedNote?.date || info?.current?.date || null;
  const latestDate =
    (latestRelease && latestRelease.version === remoteVersion ? latestRelease.date : null) ||
    info?.remote?.date ||
    null;
  const repoUrl = state?.repoUrl || null;
  const commitUrl = (commit) => (repoUrl && commit ? `${repoUrl}/commit/${commit}` : null);
  const githubUrl =
    repoUrl && behind > 0 && info?.current?.commit && info?.remote?.commit
      ? `${repoUrl}/compare/${info.current.commit}...${info.remote.commit}`
      : repoUrl;

  const commitList = (
    <>
      <ul className={styles.commits}>
        {commits.slice(0, MAX_LISTED_CHANGES).map((c) => (
          <li key={c.commit}>
            <CommitRef commit={c.commit} href={commitUrl(c.commit)} />
            <span className={styles.commitSubject}>{c.subject}</span>
            {c.date ? <span className={styles.meta}>{formatDay(c.date, locale)}</span> : null}
          </li>
        ))}
      </ul>
      {commits.length > MAX_LISTED_CHANGES ? (
        <p className={styles.hint}>{fill(t.changesMore, commits.length - MAX_LISTED_CHANGES)}</p>
      ) : null}
    </>
  );

  return (
    <div className={`${mspStyles.mspPage} ${layout.page}`}>
      <div className={mspStyles.mspLayout}>
        <div className={mspStyles.mspMain}>
          <MspPageHero
            eyebrow={t.eyebrow}
            title={t.title}
            subtitle={t.subtitle}
            icon="mdi:update"
            actions={
              <span className={styles.versionBadge} title={t.installed}>
                <Icon icon="mdi:tag-outline" aria-hidden />v{VERITAS_VERSION}
              </span>
            }
          />

          <main className={mspStyles.mspContent}>
            <div className={`${account.contentScroll} ${styles.scroll}`}>
              {loading && !state ? (
                <p className={styles.hint}>
                  <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
                </p>
              ) : null}

              {needsReload ? (
                <div className={`${styles.banner} ${styles.banner_success}`}>
                  <Icon icon="mdi:check-decagram" aria-hidden />
                  <span>{t.reloadNotice}</span>
                  <Btn size="sm" icon="mdi:reload" onClick={() => window.location.reload()}>
                    {t.reload}
                  </Btn>
                </div>
              ) : null}

              {unreachable && followingUpdate ? (
                <div className={`${styles.banner} ${styles.banner_info}`}>
                  <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
                  <span>{t.restartNotice}</span>
                </div>
              ) : null}

              {state && !state.available && !followingUpdate ? <UnavailablePanel t={t} /> : null}

              {state && (state.available || followingUpdate) ? (
                <>
                  <section className={account.sectionPanel}>
                    <div className={account.sectionBody}>
                      <div className={styles.versions}>
                        <div className={styles.versionCard}>
                          <span className={styles.label}>{t.installed}</span>
                          <strong className={styles.value}>v{installedVersion}</strong>
                          <span className={styles.meta}>
                            {installedDate
                              ? fill(t.releasedOn, formatDay(installedDate, locale), "{date}")
                              : null}
                            {installedDate && info?.current?.commit ? " · " : null}
                            <CommitRef
                              commit={info?.current?.commit}
                              href={commitUrl(info?.current?.commit)}
                            />
                          </span>
                        </div>
                        <Icon icon="mdi:arrow-right" className={styles.arrow} aria-hidden />
                        <div
                          className={`${styles.versionCard} ${behind > 0 ? styles.versionCardNew : ""}`}
                        >
                          <span className={styles.label}>{t.available}</span>
                          <strong className={styles.value}>
                            {remoteVersion ? `v${remoteVersion}` : "—"}
                          </strong>
                          <span className={styles.meta}>
                            {latestDate
                              ? fill(t.releasedOn, formatDay(latestDate, locale), "{date}")
                              : null}
                            {latestDate && info?.remote?.commit ? " · " : null}
                            <CommitRef
                              commit={info?.remote?.commit}
                              href={commitUrl(info?.remote?.commit)}
                            />
                          </span>
                        </div>
                      </div>

                      <div className={styles.summary}>
                        {behind > 0 ? (
                          <span className={`${styles.statusPill} ${styles.statusPill_warn}`}>
                            <Icon icon="mdi:arrow-up-bold-circle-outline" aria-hidden />
                            {upcoming.length > 0
                              ? fill(t.newVersions, upcoming.length)
                              : fill(t.behind, behind)}
                          </span>
                        ) : info?.remote ? (
                          <span className={`${styles.statusPill} ${styles.statusPill_ok}`}>
                            <Icon icon="mdi:check-circle-outline" aria-hidden />
                            {t.upToDate}
                          </span>
                        ) : null}
                        <span className={styles.meta}>
                          {t.branch} <code>{info?.branch || "—"}</code> · {t.lastCheck}{" "}
                          {formatDateTime(info?.checkedAt, locale) || t.never}
                        </span>
                      </div>

                      {info?.error ? (
                        <p className={`${styles.warning} ${styles.warning_error}`}>
                          <Icon icon="mdi:alert-circle-outline" aria-hidden /> {info.error}
                        </p>
                      ) : null}
                      {ahead > 0 ? (
                        <p className={styles.warning}>
                          <Icon icon="mdi:alert-outline" aria-hidden /> {fill(t.ahead, ahead)}
                        </p>
                      ) : null}
                      {dirtyFiles.length > 0 ? (
                        <p className={styles.warning}>
                          <Icon icon="mdi:alert-outline" aria-hidden /> {t.dirty}{" "}
                          <code>{dirtyFiles.join(", ")}</code>
                        </p>
                      ) : null}

                      <div className={styles.actions}>
                        <Btn
                          variant="secondary"
                          icon={checking ? "mdi:loading" : "mdi:cloud-search-outline"}
                          onClick={() => runAction("check")}
                          disabled={busy || !state.available}
                        >
                          {checking ? t.checking : t.check}
                        </Btn>
                        {behind > 0 || running ? (
                          <Btn
                            icon={running ? "mdi:loading" : "mdi:download"}
                            onClick={() => setConfirmOpen(true)}
                            disabled={busy || !state.available}
                          >
                            {running ? t.updating : t.update}
                          </Btn>
                        ) : null}
                        {canOpenMaintenance ? (
                          <Btn
                            variant="secondary"
                            icon="mdi:bullhorn-outline"
                            onClick={openMaintenance}
                            title={t.maintenanceHint}
                          >
                            {t.maintenance}
                          </Btn>
                        ) : null}
                        {githubUrl ? (
                          <a
                            className={styles.linkBtn}
                            href={githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Icon icon="mdi:github" aria-hidden />
                            {behind > 0 ? t.compareOnGithub : t.viewOnGithub}
                            <Icon
                              icon="mdi:open-in-new"
                              className={styles.linkBtnExt}
                              aria-hidden
                            />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </section>

                  {behind > 0 && upcoming.length > 0 ? (
                    <section className={account.sectionPanel}>
                      <div className={account.sectionHeader}>
                        <h2 className={account.sectionTitle}>{t.releaseTitle}</h2>
                        <p className={account.sectionDesc}>{t.releaseDesc}</p>
                      </div>
                      <div className={account.sectionBody}>
                        <ReleaseList releases={upcoming} locale={locale} t={t} />
                        {commits.length > 0 ? (
                          <details className={styles.details}>
                            <summary>{fill(t.commitsDetails, commits.length)}</summary>
                            {commitList}
                          </details>
                        ) : null}
                      </div>
                    </section>
                  ) : behind > 0 && commits.length > 0 ? (
                    <section className={account.sectionPanel}>
                      <div className={account.sectionHeader}>
                        <h2 className={account.sectionTitle}>{t.changesTitle}</h2>
                      </div>
                      <div className={account.sectionBody}>{commitList}</div>
                    </section>
                  ) : installedNote ? (
                    <section className={account.sectionPanel}>
                      <div className={account.sectionHeader}>
                        <h2 className={account.sectionTitle}>{t.installedNotesTitle}</h2>
                      </div>
                      <div className={account.sectionBody}>
                        <ReleaseList releases={[installedNote]} locale={locale} t={t} />
                      </div>
                    </section>
                  ) : null}

                  {showProgress ? (
                    <section className={account.sectionPanel}>
                      <div className={account.sectionHeader}>
                        <h2 className={account.sectionTitle}>
                          {t.progressTitle}{" "}
                          {status?.state === "success" ? (
                            <span className={`${styles.statusPill} ${styles.statusPill_ok}`}>
                              {t.stateSuccess}
                            </span>
                          ) : status?.state === "error" ? (
                            <span className={`${styles.statusPill} ${styles.statusPill_error}`}>
                              {t.stateError}
                            </span>
                          ) : (
                            <span className={`${styles.statusPill} ${styles.statusPill_info}`}>
                              {t.stateRunning}
                            </span>
                          )}
                        </h2>
                        {status?.finishedAt ? (
                          <p className={account.sectionDesc}>
                            {formatDateTime(status.finishedAt, locale)}
                            {status.fromCommit
                              ? ` · ${shortCommit(status.fromCommit)} → ${shortCommit(status.toCommit) || "?"}`
                              : ""}
                          </p>
                        ) : null}
                      </div>
                      <div className={account.sectionBody}>
                        <StepList
                          status={running ? { ...status, state: "updating" } : status}
                          t={t}
                        />
                        {status?.state === "error" && status.error ? (
                          <p className={`${styles.warning} ${styles.warning_error}`}>
                            <Icon icon="mdi:alert-circle-outline" aria-hidden /> {status.error}
                          </p>
                        ) : null}
                      </div>
                    </section>
                  ) : null}

                  <section className={account.sectionPanel}>
                    <div className={account.sectionHeader}>
                      <h2 className={account.sectionTitle}>{t.logTitle}</h2>
                    </div>
                    <div className={account.sectionBody}>
                      {state.log ? (
                        <pre ref={logRef} className={styles.log}>
                          {state.log}
                        </pre>
                      ) : (
                        <p className={styles.hint}>{t.logEmpty}</p>
                      )}
                    </div>
                  </section>
                </>
              ) : null}
            </div>
          </main>
        </div>
      </div>

      <ConfirmModal
        open={confirmOpen}
        onClose={() => (sending ? undefined : setConfirmOpen(false))}
        onConfirm={() => runAction("update")}
        confirmLoading={sending}
        title={t.confirmTitle}
        icon="mdi:update"
        confirmLabel={t.confirm}
        confirmVariant="primary"
        message={t.confirmMessage}
      />
    </div>
  );
}
