import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Icon } from "@iconify/react";
import { fetchSalesWorkTime, updateSalesWorkTime } from "../../../api/tickets/salesWorkTime";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import {
  DEFAULT_SALES_DAY_HOURS,
  MAX_SALES_DAY_HOURS,
  SALES_WORK_WEEK_ORDER,
  computeTaskWorkload,
  formatDayHoursNumber,
  formatSalesWorkWeekSummary,
  formatWorkDaysNumber,
  getSalesWeeklyHours,
  normalizeSalesWorkTime,
  salesLocaleTag,
} from "../../../utils/tickets/salesWorkTime";
import { Btn } from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { getSalesWorkTimeCopy } from "./adminSalesWorkTimeI18n";
import styles from "./AdminSalesWorkTime.module.css";

const PRESETS = {
  preset39: [0, 8, 8, 8, 8, 7, 0],
  preset35: [0, 7, 7, 7, 7, 7, 0],
};

/** Prochaine date (à partir du 4 janvier 2027, un lundi) tombant ce jour de semaine. */
function sampleDay(weekday) {
  const monday = new Date(2027, 0, 4);
  const offset = (weekday + 6) % 7;
  return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset);
}

export default function AdminSalesWorkTime() {
  const locale = useAppLocale();
  const copy = useMemo(() => getSalesWorkTimeCopy(locale), [locale]);
  const localeTag = salesLocaleTag(locale);
  const [hours, setHours] = useState(() => DEFAULT_SALES_DAY_HOURS.map(String));
  const [lastOn, setLastOn] = useState(() => [...DEFAULT_SALES_DAY_HOURS]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSalesWorkTime()
      .then((data) => {
        if (cancelled) return;
        const { dayHours } = normalizeSalesWorkTime(data);
        setHours(dayHours.map(String));
        setLastOn(dayHours.map((value, day) => value || DEFAULT_SALES_DAY_HOURS[day] || 8));
        setConfigured(data?.configured !== false);
      })
      .catch(() => {
        if (!cancelled) toast.error(copy.loadError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [copy.loadError]);

  const settings = useMemo(() => normalizeSalesWorkTime({ dayHours: hours }), [hours]);
  const weekly = getSalesWeeklyHours(settings);
  const summary = formatSalesWorkWeekSummary(
    settings,
    (day) => copy.weekdaysShort?.[day] || String(day),
    localeTag,
  );
  const workedDays = SALES_WORK_WEEK_ORDER.filter((day) => settings.dayHours[day] > 0);

  // Exemple : une tâche de 7 h sur chaque jour travaillé distinct.
  const examples = useMemo(() => {
    const seen = new Set();
    return SALES_WORK_WEEK_ORDER.filter((day) => {
      const value = settings.dayHours[day];
      if (value <= 0 || seen.has(value)) return false;
      seen.add(value);
      return true;
    }).map((day) => {
      const date = sampleDay(day);
      const start = new Date(date);
      start.setHours(8, 0, 0, 0);
      const end = new Date(date);
      end.setHours(15, 0, 0, 0);
      const load = computeTaskWorkload(
        { startAt: start.toISOString(), endAt: end.toISOString(), breaks: [] },
        settings,
      );
      return {
        day,
        text: interpolate(copy.exampleLine, {
          day: copy.weekdays?.[day] || String(day),
          hours: "7",
          days: formatWorkDaysNumber(load.days, localeTag),
        }),
      };
    });
  }, [settings, copy, localeTag]);

  const setDayHours = (day, value) => {
    setHours((prev) => prev.map((entry, index) => (index === day ? value : entry)));
  };

  const toggleDay = (day, on) => {
    if (on) {
      setDayHours(day, String(lastOn[day] || 8));
      return;
    }
    const current = Number(settings.dayHours[day]) || 0;
    if (current > 0) setLastOn((prev) => prev.map((v, i) => (i === day ? current : v)));
    setDayHours(day, "0");
  };

  const applyPreset = (key) => {
    const preset = PRESETS[key];
    if (!preset) return;
    setHours(preset.map(String));
    setLastOn(preset.map((value, day) => value || lastOn[day] || 8));
  };

  const save = async () => {
    setSaving(true);
    try {
      const { settings: saved } = await updateSalesWorkTime(settings);
      const next = normalizeSalesWorkTime(saved || settings);
      setHours(next.dayHours.map(String));
      setConfigured(true);
      toast.success(copy.saveSuccess);
    } catch (err) {
      toast.error(err.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.loading}>
        <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
        {copy.loading}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.columns}>
        <SettingsSection
          title={copy.title}
          description={copy.description}
          icon="mdi:calendar-clock"
          action={
            <div className={styles.presets} aria-label={copy.presetsLabel}>
              {Object.keys(PRESETS).map((key) => (
                <Btn
                  key={key}
                  variant="secondary"
                  size="sm"
                  icon="mdi:calendar-week"
                  onClick={() => applyPreset(key)}
                >
                  {copy[key]}
                </Btn>
              ))}
            </div>
          }
        >
          {!configured ? (
            <p className={styles.notice}>
              <Icon icon="mdi:information-outline" aria-hidden />
              {copy.notSavedYet}
            </p>
          ) : null}
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{copy.dayColumn}</th>
                <th>{copy.workedColumn}</th>
                <th>{copy.hoursColumn}</th>
              </tr>
            </thead>
            <tbody>
              {SALES_WORK_WEEK_ORDER.map((day) => {
                const value = settings.dayHours[day];
                const on = value > 0;
                return (
                  <tr key={day} className={on ? "" : styles.rowOff}>
                    <td className={styles.dayCell}>{copy.weekdays?.[day] || day}</td>
                    <td>
                      <label className={styles.toggle}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) => toggleDay(day, e.target.checked)}
                        />
                        <span>{on ? copy.worked : copy.off}</span>
                      </label>
                    </td>
                    <td>
                      <div className={styles.hoursCell}>
                        <input
                          type="number"
                          className={styles.hoursInput}
                          min={0}
                          max={MAX_SALES_DAY_HOURS}
                          step={0.25}
                          value={hours[day]}
                          disabled={!on}
                          aria-label={`${copy.weekdays?.[day] || day} — ${copy.hoursColumn}`}
                          onChange={(e) => setDayHours(day, e.target.value)}
                          onBlur={() => setDayHours(day, String(settings.dayHours[day]))}
                        />
                        <span className={styles.unit}>{copy.hoursUnit}</span>
                        <span className={styles.bar} aria-hidden>
                          <span
                            className={styles.barFill}
                            style={{ width: `${Math.min(100, (value / 12) * 100)}%` }}
                          />
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className={styles.total}>
            <Icon icon="mdi:sigma" aria-hidden />
            <strong>
              {interpolate(copy.total, { hours: formatDayHoursNumber(weekly, localeTag) })}
            </strong>
            {summary ? <span className={styles.totalSummary}>· {summary}</span> : null}
          </p>
          {workedDays.length === 0 ? <p className={styles.notice}>{copy.noWorkedDay}</p> : null}
        </SettingsSection>

        <SettingsSection
          title={copy.howTitle}
          description={copy.howDescription}
          icon="mdi:information-outline"
        >
          <ul className={styles.howList}>
            <li>{copy.how1}</li>
            <li>{copy.how2}</li>
            <li>{copy.how3}</li>
            <li>{copy.how4}</li>
          </ul>
          {examples.length > 0 ? (
            <div className={styles.example}>
              <span className={styles.exampleTitle}>{copy.exampleTitle}</span>
              <ul>
                {examples.map((row) => (
                  <li key={row.day}>{row.text}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </SettingsSection>
      </div>

      <div className={styles.footer}>
        <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving}>
          {saving ? copy.saving : copy.save}
        </Btn>
      </div>
    </div>
  );
}
