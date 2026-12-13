import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  backupDownloadUrl,
  createBackup,
  deleteBackup,
  getBackupPlan,
  listBackups,
  restoreBackup,
  saveBackupPlan,
} from "../../../api/platform/backups";
import type { BackupFile, BackupPlan } from "../../../api/platform/backups";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getBackupsCopy } from "./adminBackupsI18n";
import {
  Badge,
  Btn,
  BtnIcon,
  ConfirmModal,
  Field,
  FormGrid,
  Input,
  NumberStepper,
  Select,
  Switch,
  Table,
} from "../AdminUi";
import SettingsSection from "./AdminGeneralSettingsSection";
import ui from "../AdminUi.module.css";
import s from "./AdminBackups.module.css";

const DAILY = /^(\d{1,2}) (\d{1,2}) \* \* \*$/;

function formatSize(bytes: number, locale: string): string {
  const units = ["o", "Ko", "Mo", "Go"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}`;
}

function formatDate(value: string | undefined, locale: string): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

type Pending = { kind: "restore" | "delete"; file: BackupFile } | null;

/** Administration → Maintenance: database backups (plan, last run, files). */
export default function AdminBackups() {
  const locale: string = useAppLocale() || "fr";
  const t = useMemo(() => getBackupsCopy(locale), [locale]);

  const [plan, setPlan] = useState<BackupPlan | null>(null);
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState<"daily" | "custom">("daily");
  const [time, setTime] = useState("02:00");
  const [cron, setCron] = useState("0 2 * * *");
  const [retention, setRetention] = useState(14);
  const [savingPlan, setSavingPlan] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextPlan, nextFiles] = await Promise.all([getBackupPlan(), listBackups()]);
      setPlan(nextPlan);
      setFiles(nextFiles);
      setEnabled(nextPlan.enabled);
      setRetention(nextPlan.retention_days);
      setCron(nextPlan.schedule);
      const daily = DAILY.exec(nextPlan.schedule);
      if (daily) {
        setMode("daily");
        setTime(`${daily[2]!.padStart(2, "0")}:${daily[1]!.padStart(2, "0")}`);
      } else {
        setMode("custom");
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const schedule = useMemo(() => {
    if (mode === "custom") return cron.trim();
    const [hours = "2", minutes = "0"] = time.split(":");
    return `${Number(minutes)} ${Number(hours)} * * *`;
  }, [mode, cron, time]);

  const handleSavePlan = async () => {
    setSavingPlan(true);
    try {
      await saveBackupPlan({ enabled, schedule, retention_days: retention });
      toast.success(t.planSaved);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingPlan(false);
    }
  };

  const handleBackupNow = async () => {
    setBackingUp(true);
    try {
      await createBackup();
      toast.success(t.backupDone);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBackingUp(false);
      await load();
    }
  };

  const handleConfirm = async () => {
    if (!pending) return;
    setActing(true);
    try {
      if (pending.kind === "restore") {
        await restoreBackup(pending.file.filename);
        toast.success(t.restoreDone);
      } else {
        await deleteBackup(pending.file.filename);
        toast.success(t.deleted);
      }
      setPending(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setActing(false);
    }
  };

  const lastRun = plan?.last_run ?? null;

  const columns = [
    { key: "filename", label: t.file },
    {
      key: "date",
      label: t.date,
      width: "190px",
      render: (row: BackupFile) => formatDate(row.modified_at, locale),
    },
    {
      key: "size",
      label: t.size,
      width: "110px",
      render: (row: BackupFile) => formatSize(row.size, locale),
    },
    {
      key: "kind",
      label: t.kind,
      width: "130px",
      render: (row: BackupFile) => (
        <Badge variant={row.automatic ? "muted" : "default"}>
          {row.automatic ? t.auto : t.handmade}
        </Badge>
      ),
    },
    {
      key: "actions",
      label: "",
      width: "130px",
      render: (row: BackupFile) => (
        <div className={s.actions}>
          <a
            className={s.iconLink}
            href={backupDownloadUrl(row.filename)}
            title={t.download}
            aria-label={`${t.download} ${row.filename}`}
            download
          >
            <Icon icon="mdi:download-outline" />
          </a>
          <BtnIcon
            icon="mdi:backup-restore"
            title={t.restore}
            onClick={() => setPending({ kind: "restore", file: row })}
          />
          <BtnIcon
            icon="mdi:trash-can-outline"
            variant="danger"
            title={t.delete}
            onClick={() => setPending({ kind: "delete", file: row })}
          />
        </div>
      ),
    },
  ];

  return (
    <SettingsSection icon="mdi:database-clock-outline" title={t.title} description={t.description}>
      <div className={s.status} data-testid="backup-last-run">
        <span className={s.statusLabel}>{t.lastRun}</span>
        {lastRun ? (
          <>
            <Badge variant={lastRun.status === "success" ? "success" : "warn"}>
              {lastRun.status === "success" ? t.success : t.failed}
            </Badge>
            <span>
              {formatDate(lastRun.at, locale)} ·{" "}
              {lastRun.trigger === "schedule" ? t.scheduled : t.manual}
              {lastRun.status === "success" && lastRun.size
                ? ` · ${formatSize(lastRun.size, locale)}`
                : ""}
            </span>
            {lastRun.status === "error" && lastRun.error ? (
              <span className={s.error}>{lastRun.error}</span>
            ) : null}
          </>
        ) : (
          <span>
            {t.never} {t.neverHint}
          </span>
        )}
      </div>

      <div className={ui.toolRow}>
        <div className={ui.toolLeft}>
          <Switch
            checked={enabled}
            onChange={setEnabled}
            label={`${t.planTitle} : ${enabled ? t.enabled : t.disabled}`}
          />
        </div>
        <Btn icon="mdi:content-save-outline" onClick={handleSavePlan} disabled={savingPlan}>
          {t.savePlan}
        </Btn>
      </div>

      <FormGrid cols={3}>
        <Field label={t.frequency}>
          <Select
            value={mode}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              setMode(e.target.value === "custom" ? "custom" : "daily")
            }
            disabled={!enabled}
          >
            <option value="daily">{t.daily}</option>
            <option value="custom">{t.custom}</option>
          </Select>
        </Field>
        {mode === "daily" ? (
          <Field label={t.time}>
            <Input
              type="time"
              value={time}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTime(e.target.value)}
              disabled={!enabled}
            />
          </Field>
        ) : (
          <Field label={t.cron} hint={t.cronHint}>
            <Input
              value={cron}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCron(e.target.value)}
              disabled={!enabled}
              spellCheck={false}
            />
          </Field>
        )}
        <Field label={t.retention} hint={t.retentionHint}>
          <NumberStepper
            block
            value={retention}
            onChange={(value: number) => setRetention(value)}
            min={1}
            max={365}
            suffix={t.days}
            ariaLabel={t.retention}
            disabled={!enabled}
          />
        </Field>
      </FormGrid>

      <div className={`${ui.toolRow} ${s.filesHeader}`}>
        <div className={ui.toolLeft}>
          <strong>{t.files}</strong>
        </div>
        <Btn icon="mdi:database-export-outline" onClick={handleBackupNow} disabled={backingUp}>
          {backingUp ? t.backingUp : t.backupNow}
        </Btn>
      </div>
      <Table
        columns={columns}
        rows={files.map((f) => ({ ...f, id: f.filename }))}
        emptyMessage={t.empty}
      />
      <p className={s.hint}>{t.offsiteHint}</p>

      <ConfirmModal
        open={Boolean(pending)}
        onClose={() => (acting ? undefined : setPending(null))}
        onConfirm={handleConfirm}
        confirmLoading={acting}
        title={pending?.kind === "restore" ? t.restoreTitle : t.deleteTitle}
        icon={pending?.kind === "restore" ? "mdi:backup-restore" : "mdi:trash-can-outline"}
        confirmLabel={pending?.kind === "restore" ? t.restoreConfirm : t.delete}
        message={(pending?.kind === "restore" ? t.restoreMessage : t.deleteMessage).replace(
          "{file}",
          pending?.file.filename ?? "",
        )}
      />
    </SettingsSection>
  );
}
