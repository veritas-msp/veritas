import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  applyCheckmkMapping,
  fetchCheckmkMappingAssistant,
} from "../../../api/supervision/checkmkAssistant";
import { showError, showSuccess } from "../../../utils/toast";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import checkmkStyles from "./CheckmkIntegrationModal.module.css";
import styles from "./CheckmkLot1.module.css";

const UNMAPPED_PAGE = 30;

const suggestionKey = (s) => `${s.hostName}|${s.family}|${s.equipmentId}`;

export default function CheckmkMappingAssistant({ copy, disabled = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [progress, setProgress] = useState(null);
  const [unmappedShown, setUnmappedShown] = useState(UNMAPPED_PAGE);

  const analyse = async () => {
    setLoading(true);
    try {
      const next = await fetchCheckmkMappingAssistant();
      setData(next);
      setSelected(
        new Set(next.suggestions.filter((s) => s.confidence === "high").map(suggestionKey)),
      );
      setUnmappedShown(UNMAPPED_PAGE);
    } catch (err) {
      showError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const chosen = useMemo(
    () => (data?.suggestions || []).filter((s) => selected.has(suggestionKey(s))),
    [data, selected],
  );

  const toggle = (key) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const apply = async () => {
    let ok = 0;
    let failed = 0;
    setProgress({ done: 0, total: chosen.length });
    for (const suggestion of chosen) {
      try {
        await applyCheckmkMapping({
          clientId: suggestion.clientId,
          family: suggestion.family,
          equipmentId: suggestion.equipmentId,
          hostName: suggestion.hostName,
          site: suggestion.site,
        });
        ok += 1;
      } catch {
        failed += 1;
      }
      setProgress({ done: ok + failed, total: chosen.length });
    }
    setProgress(null);
    (failed ? showError : showSuccess)(copy.applied(ok, failed));
    await analyse();
  };

  const busy = loading || Boolean(progress) || disabled;

  return (
    <>
      <div className={`${formStyles.sectionHead} ${checkmkStyles.sectionHead}`}>
        <h3 className={checkmkStyles.sectionTitle}>{copy.mappingTitle}</h3>
        <p className={checkmkStyles.sectionSubtitle}>{copy.mappingDesc}</p>
      </div>

      <div className={checkmkStyles.logsToolbar}>
        <button type="button" className={formStyles.primaryBtn} onClick={analyse} disabled={busy}>
          <Icon
            icon={loading ? "mdi:loading" : "mdi:magnify-scan"}
            className={loading ? formStyles.spinning : ""}
            aria-hidden
          />
          {loading ? copy.analysing : copy.analyse}
        </button>
        {data ? <span className={styles.muted}>{copy.stats(data.stats)}</span> : null}
      </div>

      {data ? (
        <>
          <div className={styles.listHead}>
            <h4 className={styles.setupTitle}>{copy.suggestionsTitle(data.suggestions.length)}</h4>
            {data.suggestions.length ? (
              <div className={styles.listActions}>
                <button
                  type="button"
                  className={formStyles.ghostBtn}
                  onClick={() =>
                    setSelected(
                      new Set(
                        data.suggestions.filter((s) => s.confidence === "high").map(suggestionKey),
                      ),
                    )
                  }
                  disabled={busy}
                >
                  {copy.selectHigh}
                </button>
                <button
                  type="button"
                  className={formStyles.primaryBtn}
                  onClick={apply}
                  disabled={busy || !chosen.length}
                >
                  <Icon icon="mdi:link-variant" aria-hidden />
                  {progress
                    ? copy.applying(progress.done, progress.total)
                    : copy.apply(chosen.length)}
                </button>
              </div>
            ) : null}
          </div>

          {data.suggestions.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th aria-label="" />
                    <th>{copy.colHost}</th>
                    <th>{copy.colEquipment}</th>
                    <th>{copy.colWhy}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.suggestions.map((s) => {
                    const key = suggestionKey(s);
                    return (
                      <tr key={key} onClick={() => !busy && toggle(key)}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selected.has(key)}
                            onChange={() => toggle(key)}
                            onClick={(e) => e.stopPropagation()}
                            disabled={busy}
                            aria-label={`${s.hostName} → ${s.equipmentName}`}
                          />
                        </td>
                        <td>
                          <strong>{s.hostName}</strong>
                          <span className={styles.sub}>
                            {[s.hostIp, s.folder].filter(Boolean).join(" · ")}
                          </span>
                        </td>
                        <td>
                          <strong>{s.equipmentName}</strong>
                          <span className={styles.sub}>
                            {[s.clientName, s.equipmentIp].filter(Boolean).join(" · ")}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`${styles.pill} ${s.confidence === "high" ? styles.pillHigh : styles.pillMedium}`}
                          >
                            {s.confidence === "high" ? copy.high : copy.medium}
                          </span>
                          <span className={styles.sub}>
                            {s.reasons.map((r) => copy.reasons[r] || r).join(" + ")}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={formStyles.sectionDesc}>{copy.noSuggestion}</p>
          )}

          {data.unmappedHosts.length ? (
            <div className={styles.setup}>
              <h4 className={styles.setupTitle}>{copy.unmappedTitle(data.unmappedHosts.length)}</h4>
              <p className={styles.muted}>{copy.unmappedHint}</p>
              <ul className={styles.hostList}>
                {data.unmappedHosts.slice(0, unmappedShown).map((host) => (
                  <li key={host.hostName}>
                    <strong>{host.hostName}</strong>
                    <span className={styles.sub}>
                      {[host.ip, host.folder, host.ambiguous ? copy.ambiguous : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
              {data.unmappedHosts.length > unmappedShown ? (
                <button
                  type="button"
                  className={formStyles.ghostBtn}
                  onClick={() => setUnmappedShown((n) => n + UNMAPPED_PAGE)}
                >
                  {copy.showMore(
                    Math.min(UNMAPPED_PAGE, data.unmappedHosts.length - unmappedShown),
                  )}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
