import { useState } from "react";
import { toast } from "react-toastify";
import { useAuthContext } from "../../../contexts/AuthContext";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { AddIcon, TrashIcon } from "../../Misc/Icons/AppIcons";
import styles from "./TimeEntriesPanel.module.css";

function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Time spent: entry form + list. The parent persists the entries (campaign or
 * project `management.timeEntries`) through `onChange(nextEntries)`.
 */
export default function TimeEntriesPanel({
  entries = [],
  onChange,
  saving = false,
  copy = {},
  canEdit = true,
}) {
  const locale = useAppLocale();
  const { user: currentUser } = useAuthContext();
  const [hoursInput, setHoursInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [dateInput, setDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const list = Array.isArray(entries) ? entries : [];

  const handleAdd = async () => {
    const hours = Number(hoursInput);
    if (!Number.isFinite(hours) || hours <= 0) {
      toast.error(copy.invalidHours);
      return;
    }
    const entry = {
      id: newId(),
      date: dateInput || new Date().toISOString().slice(0, 10),
      hours,
      note: noteInput.trim(),
      userId: currentUser?.id || null,
      userName: currentUser?.name || currentUser?.username || currentUser?.email || "",
      createdAt: new Date().toISOString(),
    };
    try {
      await onChange([entry, ...list]);
      setHoursInput("");
      setNoteInput("");
      toast.success(copy.timeAdded);
    } catch {
      // the parent already reported the error
    }
  };

  const handleDelete = async (entryId) => {
    try {
      await onChange(list.filter((entry) => entry.id !== entryId));
    } catch {
      // the parent already reported the error
    }
  };

  return (
    <div className={styles.root}>
      {copy.timeHint ? <p className={styles.hint}>{copy.timeHint}</p> : null}
      {canEdit ? (
        <div className={styles.timeForm}>
          <label className={styles.field}>
            <span>{copy.date}</span>
            <input type="date" value={dateInput} onChange={(e) => setDateInput(e.target.value)} />
          </label>
          <label className={styles.field}>
            <span>{copy.hours}</span>
            <input
              type="number"
              min="0.25"
              step="0.25"
              value={hoursInput}
              onChange={(e) => setHoursInput(e.target.value)}
              placeholder="1.5"
            />
          </label>
          <label className={`${styles.field} ${styles.fieldGrow}`.trim()}>
            <span>{copy.timeNote}</span>
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder={copy.timeNotePlaceholder}
            />
          </label>
          <button type="button" className={styles.primaryBtn} onClick={handleAdd} disabled={saving}>
            <AddIcon aria-hidden />
            {copy.addTime}
          </button>
        </div>
      ) : null}
      <ul className={styles.timeList}>
        {list.length === 0 ? (
          <li className={styles.empty}>{copy.timeEmpty}</li>
        ) : (
          list.map((entry) => (
            <li key={entry.id} className={styles.timeItem}>
              <div className={styles.timeMain}>
                <strong>
                  {Number(entry.hours).toLocaleString(locale, { maximumFractionDigits: 2 })} h
                </strong>
                <span>{entry.date ? new Date(entry.date).toLocaleDateString(locale) : "—"}</span>
                {entry.userName ? <span className={styles.muted}>{entry.userName}</span> : null}
              </div>
              {entry.note ? <p className={styles.timeNoteText}>{entry.note}</p> : null}
              {canEdit ? (
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => handleDelete(entry.id)}
                  disabled={saving}
                  aria-label={copy.deleteTime}
                  title={copy.deleteTime}
                >
                  <TrashIcon />
                </button>
              ) : null}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
