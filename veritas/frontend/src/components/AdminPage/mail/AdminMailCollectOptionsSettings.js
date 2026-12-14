import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  fetchTicketAutomationConfig,
  getTicketAutomationConfig,
  saveTicketAutomationConfig,
} from "../../../utils/tickets/ticketAutomationStorage";
import {
  DEFAULT_MAIL_COLLECT_SETTINGS,
  normalizeMailCollectSettings,
} from "../../../utils/tickets/mailCollectSettingsConstants";
import { Field, Btn, Switch, ChoiceGroup, FieldRow, NumberStepper, FormGrid } from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "../platform/AdminGeneralSettingsLoading";
import styles from "./AdminMailCollectOptionsSettings.module.css";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  getAdminMailCollectCopy,
  getLocalizedOrphanReplyOptions,
  getLocalizedUnmatchedMailOptions,
} from "./adminMailCollectI18n";
import { getMailFilteringCopy } from "./mailFilteringI18n";

export default function AdminMailCollectOptionsSettings() {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminMailCollectCopy(locale), [locale]);
  const opt = copy.options;
  const screen = useMemo(() => getMailFilteringCopy(locale).screening, [locale]);
  const orphanOptions = useMemo(() => getLocalizedOrphanReplyOptions(copy), [copy]);
  const unmatchedOptions = useMemo(() => getLocalizedUnmatchedMailOptions(copy), [copy]);
  const orphanSegmentOptions = useMemo(
    () =>
      orphanOptions.map(({ value, label }) => ({
        value,
        label,
      })),
    [orphanOptions],
  );
  const unmatchedSegmentOptions = useMemo(
    () =>
      unmatchedOptions.map(({ value, label }) => ({
        value,
        label,
      })),
    [unmatchedOptions],
  );
  const [form, setForm] = useState(() =>
    normalizeMailCollectSettings(DEFAULT_MAIL_COLLECT_SETTINGS),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const orphanHint = useMemo(
    () =>
      orphanOptions.find((item) => item.value === form.orphanReplyBehavior)?.subtitle ||
      opt.orphanReply.hintFallback,
    [form.orphanReplyBehavior, orphanOptions, opt.orphanReply.hintFallback],
  );
  const unmatchedHint = useMemo(
    () =>
      unmatchedOptions.find((item) => item.value === form.unmatchedBehavior)?.subtitle ||
      opt.unmatched.hintFallback,
    [form.unmatchedBehavior, unmatchedOptions, opt.unmatched.hintFallback],
  );

  useEffect(() => {
    const cached = getTicketAutomationConfig();
    if (cached?.mailCollectSettings) {
      setForm(normalizeMailCollectSettings(cached.mailCollectSettings));
    }
    fetchTicketAutomationConfig()
      .then((config) => {
        setForm(normalizeMailCollectSettings(config?.mailCollectSettings));
      })
      .catch(() => toast.error(copy.toast.loadError))
      .finally(() => setLoading(false));
  }, [copy.toast.loadError]);

  const patch = (partial) =>
    setForm((prev) => ({
      ...prev,
      ...partial,
    }));

  const save = async () => {
    setSaving(true);
    try {
      const current = getTicketAutomationConfig();
      const normalized = normalizeMailCollectSettings(form);
      await saveTicketAutomationConfig({
        ...current,
        mailCollectSettings: normalized,
      });
      setForm(normalized);
      toast.success(copy.toast.saveSuccess);
    } catch (err) {
      toast.error(err.message || copy.toast.saveError);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <AdminGeneralSettingsLoading message={opt.loading} />;
  }

  return (
    <div className={styles.layout}>
      <SettingsSection
        title={opt.cardTitle}
        description={opt.cardDescription}
        icon="mdi:cog-outline"
      >
        <div className={styles.groups}>
          <section className={styles.group}>
            <header className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{opt.groups.thread.title}</h3>
              <p className={styles.groupDesc}>{opt.groups.thread.description}</p>
            </header>

            <FormGrid cols={2}>
              <FieldRow
                icon="mdi:email-sync-outline"
                label={opt.threadReplies.label}
                hint={opt.threadReplies.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.threadRepliesEnabled}
                  onChange={(on) =>
                    patch({
                      threadRepliesEnabled: on,
                    })
                  }
                />
              </FieldRow>

              <FieldRow
                icon="mdi:email-arrow-right-outline"
                label={opt.replyByEmail?.label || opt.threadReplies.label}
                hint={opt.replyByEmail?.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.replyByEmailEnabled !== false}
                  onChange={(on) =>
                    patch({
                      replyByEmailEnabled: on,
                    })
                  }
                />
              </FieldRow>

              <FieldRow
                icon="mdi:content-duplicate"
                label={opt.deduplicate.label}
                hint={opt.deduplicate.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.deduplicateByMessageId}
                  onChange={(on) =>
                    patch({
                      deduplicateByMessageId: on,
                    })
                  }
                />
              </FieldRow>
            </FormGrid>

            {form.threadRepliesEnabled ? (
              <div className={styles.subOption}>
                <Field
                  label={opt.orphanReply.label}
                  hint={orphanHint || opt.orphanReply.hintFallback}
                >
                  <ChoiceGroup
                    variant="segment"
                    ariaLabel={opt.orphanReply.ariaLabel}
                    value={form.orphanReplyBehavior}
                    options={orphanSegmentOptions}
                    onChange={(value) =>
                      patch({
                        orphanReplyBehavior: value,
                      })
                    }
                  />
                </Field>
              </div>
            ) : null}
          </section>

          <section className={styles.group}>
            <header className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{opt.groups.filing.title}</h3>
              <p className={styles.groupDesc}>{opt.groups.filing.description}</p>
            </header>

            <FormGrid cols={2}>
              <FieldRow
                icon="mdi:folder-move-outline"
                label={opt.moveOnSuccess.label}
                hint={opt.moveOnSuccess.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.moveOnSuccess !== false}
                  onChange={(on) =>
                    patch({
                      moveOnSuccess: on,
                    })
                  }
                />
              </FieldRow>
              <FieldRow
                icon="mdi:folder-cancel-outline"
                label={opt.moveOnReject.label}
                hint={opt.moveOnReject.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.moveOnReject !== false}
                  onChange={(on) =>
                    patch({
                      moveOnReject: on,
                    })
                  }
                />
              </FieldRow>
              <FieldRow
                icon="mdi:email-check-outline"
                label={opt.markSeen.label}
                hint={opt.markSeen.hint}
                className={styles.compactRow}
              >
                <Switch
                  checked={form.markSeenAfterProcess !== false}
                  onChange={(on) =>
                    patch({
                      markSeenAfterProcess: on,
                    })
                  }
                />
              </FieldRow>
            </FormGrid>
          </section>

          <section className={styles.group}>
            <header className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{screen.title}</h3>
              <p className={styles.groupDesc}>{screen.description}</p>
            </header>

            <FormGrid cols={2}>
              {[
                ["screenAutoReplies", "mdi:email-sync-outline", screen.autoReplies],
                ["screenSystemSenders", "mdi:robot-outline", screen.systemSenders],
                ["screenBulkMail", "mdi:email-multiple-outline", screen.bulk],
                ["loopProtectionEnabled", "mdi:sync-alert", screen.loop],
              ].map(([key, icon, text]) => (
                <FieldRow
                  key={key}
                  icon={icon}
                  label={text.label}
                  hint={text.hint}
                  className={styles.compactRow}
                >
                  <Switch checked={form[key] !== false} onChange={(on) => patch({ [key]: on })} />
                </FieldRow>
              ))}
            </FormGrid>
            <FormGrid cols={2}>
              <Field label={screen.loopMax.label}>
                <div className={styles.stepperWrap}>
                  <NumberStepper
                    min={5}
                    max={500}
                    value={form.loopMaxPerSenderPerHour}
                    onChange={(value) => patch({ loopMaxPerSenderPerHour: value })}
                    ariaLabel={screen.loopMax.aria}
                  />
                </div>
              </Field>
              <Field label={screen.retention.label}>
                <div className={styles.stepperWrap}>
                  <NumberStepper
                    min={1}
                    max={365}
                    value={form.quarantineRetentionDays}
                    onChange={(value) => patch({ quarantineRetentionDays: value })}
                    ariaLabel={screen.retention.aria}
                  />
                </div>
              </Field>
            </FormGrid>
          </section>

          <section className={styles.group}>
            <header className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{opt.groups.unmatched.title}</h3>
              <p className={styles.groupDesc}>{opt.groups.unmatched.description}</p>
            </header>

            <Field label={opt.unmatched.label} hint={unmatchedHint || opt.unmatched.hintFallback}>
              <ChoiceGroup
                variant="segment"
                ariaLabel={opt.unmatched.ariaLabel}
                value={form.unmatchedBehavior}
                options={unmatchedSegmentOptions}
                onChange={(value) =>
                  patch({
                    unmatchedBehavior: value,
                  })
                }
              />
            </Field>
          </section>

          <section className={styles.group}>
            <header className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{opt.groups.logs.title}</h3>
              <p className={styles.groupDesc}>{opt.groups.logs.description}</p>
            </header>

            <Field label={opt.maxLogEntries.label} hint={opt.maxLogEntries.hint}>
              <div className={styles.stepperWrap}>
                <NumberStepper
                  min={50}
                  max={2000}
                  value={form.maxLogEntriesPerCollector}
                  onChange={(value) =>
                    patch({
                      maxLogEntriesPerCollector: value,
                    })
                  }
                  ariaLabel={opt.maxLogEntries.ariaLabel}
                />
              </div>
            </Field>
          </section>
        </div>
      </SettingsSection>

      <div className={styles.footerBar}>
        <p className={styles.footerHint}>{opt.footerHint}</p>
        <div className={styles.footerActions}>
          <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving}>
            {saving ? copy.common.saving : copy.common.save}
          </Btn>
        </div>
      </div>
    </div>
  );
}
