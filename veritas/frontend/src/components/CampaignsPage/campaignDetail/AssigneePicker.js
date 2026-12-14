import { useId, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import styles from "./campaignDetail.module.css";

const MAX_SUGGESTIONS = 8;

function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function userLabel(user) {
  return user?.username || user?.email || String(user?.id ?? "");
}

/**
 * Intervenants d'une étape : recherche par nom ou e-mail, choix dans les suggestions,
 * personnes retenues en pastilles retirables. Remplace la liste de cases de tous les agents.
 * @param {{ users: any[], value: string[], onChange: (ids: string[]) => void, copy: any, label: string }} props
 */
export default function AssigneePicker({ users, value, onChange, copy, label }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listId = useId();
  const byId = useMemo(() => new Map(users.map((u) => [String(u.id), u])), [users]);
  const selected = value.map((id) => byId.get(String(id))).filter(Boolean);

  const suggestions = useMemo(() => {
    const needle = normalize(query.trim());
    return users
      .filter((u) => !value.includes(String(u.id)))
      .filter((u) => !needle || normalize(`${u.username || ""} ${u.email || ""}`).includes(needle))
      .slice(0, MAX_SUGGESTIONS);
  }, [users, value, query]);

  const add = (user) => {
    onChange([...value, String(user.id)]);
    setQuery("");
    setActive(0);
    inputRef.current?.focus();
  };
  const remove = (id) => onChange(value.filter((v) => v !== String(id)));

  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter") {
      if (open && suggestions[active]) {
        event.preventDefault();
        add(suggestions[active]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "Backspace" && !query && selected.length) {
      remove(selected[selected.length - 1].id);
    }
  };

  const showList = open && (query.trim() || suggestions.length);

  return (
    <div className={styles.field}>
      {label}
      <div className={styles.picker}>
        {selected.length ? (
          <ul className={styles.pickerChips} aria-label={label}>
            {selected.map((user) => (
              <li key={user.id} className={styles.pickerChip}>
                <Icon icon="mdi:account-outline" aria-hidden />
                <span>{userLabel(user)}</span>
                <button
                  type="button"
                  className={styles.pickerChipRemove}
                  onClick={() => remove(user.id)}
                  aria-label={`${copy.assigneesRemove} ${userLabel(user)}`}
                >
                  <Icon icon="mdi:close" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className={styles.pickerInputWrap}>
          <Icon icon="mdi:magnify" aria-hidden />
          <input
            ref={inputRef}
            className={styles.pickerInput}
            role="combobox"
            aria-expanded={Boolean(showList)}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label={copy.assigneesSearch}
            placeholder={copy.assigneesSearch}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onKeyDown={onKeyDown}
          />
        </div>
        {showList ? (
          <ul id={listId} role="listbox" className={styles.pickerList}>
            {suggestions.length ? (
              suggestions.map((user, index) => (
                <li
                  key={user.id}
                  role="option"
                  aria-selected={index === active}
                  className={`${styles.pickerOption} ${index === active ? styles.pickerOptionActive : ""}`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    add(user);
                  }}
                  onMouseEnter={() => setActive(index)}
                >
                  <span className={styles.pickerOptionName}>{userLabel(user)}</span>
                  {user.username && user.email ? (
                    <span className={styles.pickerOptionSub}>{user.email}</span>
                  ) : null}
                </li>
              ))
            ) : (
              <li className={styles.pickerEmpty}>{copy.assigneesNone}</li>
            )}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
