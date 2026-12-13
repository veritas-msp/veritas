import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { Btn, Modal, ModalFooter } from "../AdminUi";
import { interpolate } from "../adminRmmI18n";
import { canRequestAgentUpdate } from "./rmmAgentUpdateState";
import styles from "./AdminRmm.module.css";

const WAVE_PRESETS = [5, 10, 25, 50];

/**
 * Confirms a remote update on a list of agents.
 * mode: "selection" (checked rows) | "outdated" (behind, in the filtered list) | "failed" (retry).
 * `agents` is the already-scoped list; only agents a request applies to are sent.
 */
export default function RmmAgentBulkUpdateModal({
  open,
  mode = "selection",
  copy,
  agents = [],
  saving = false,
  onClose,
  onConfirm,
}) {
  const m = copy.modal;
  const [wave, setWave] = useState(0); // 0 = all

  useEffect(() => {
    if (open) setWave(0);
  }, [open, mode]);

  const eligible = useMemo(() => agents.filter(canRequestAgentUpdate), [agents]);
  const targets = useMemo(() => (wave > 0 ? eligible.slice(0, wave) : eligible), [eligible, wave]);

  if (!open) return null;

  const title =
    mode === "outdated" ? m.outdatedTitle : mode === "failed" ? m.retryTitle : m.selectionTitle;
  const scope = mode === "selection" ? m.scopeSelection : m.scopeFiltered;
  const handleClose = () => {
    if (!saving) onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      icon="mdi:cloud-download-outline"
      width="560px"
      footer={
        <ModalFooter
          onCancel={handleClose}
          onConfirm={() => onConfirm(targets)}
          confirmLabel={interpolate(m.confirm, { count: String(targets.length) })}
          confirmVariant="primary"
          confirmDisabled={targets.length === 0 || saving}
          confirmLoading={saving}
        />
      }
    >
      <div className={styles.bulkUpdateBody}>
        <p className={styles.bulkUpdateHint}>
          {scope}{" "}
          {interpolate(m.eligible, {
            eligible: String(eligible.length),
            total: String(agents.length),
          })}
        </p>

        {eligible.length > 1 ? (
          <div className={styles.bulkUpdateField}>
            <span>{m.wave}</span>
            <div className={styles.bulkUpdateWavePresets}>
              <Btn
                variant={wave === 0 ? "primary" : "secondary"}
                onClick={() => setWave(0)}
                disabled={saving}
              >
                {interpolate(m.waveAll, { count: String(eligible.length) })}
              </Btn>
              {WAVE_PRESETS.filter((size) => size < eligible.length).map((size) => (
                <Btn
                  key={size}
                  variant={wave === size ? "primary" : "secondary"}
                  onClick={() => setWave(size)}
                  disabled={saving}
                >
                  {interpolate(m.waveFirst, { count: String(size) })}
                </Btn>
              ))}
            </div>
            {wave > 0 ? <p className={styles.bulkUpdateHint}>{m.waveHint}</p> : null}
          </div>
        ) : null}

        {targets.length === 0 ? (
          <p className={styles.bulkUpdateEmpty}>{m.none}</p>
        ) : (
          <ul className={styles.bulkUpdatePreview}>
            {targets.slice(0, 8).map((agent) => (
              <li key={agent.id}>
                <strong>{agent.hostname || agent.machine_id || agent.id}</strong>
                <span>
                  {(agent.client_name || "—") +
                    " · " +
                    (agent.agent_version || "?") +
                    (agent.latest_agent_version ? ` → ${agent.latest_agent_version}` : "")}
                </span>
              </li>
            ))}
            {targets.length > 8 ? (
              <li className={styles.bulkUpdateMore}>
                {interpolate(m.andMore, { count: String(targets.length - 8) })}
              </li>
            ) : null}
          </ul>
        )}

        <div className={styles.bulkUpdateSummary}>
          <Icon icon="mdi:progress-check" aria-hidden />
          <span>{m.tracking}</span>
        </div>
      </div>
    </Modal>
  );
}
