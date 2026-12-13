import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { Input } from "../AdminUi";
import styles from "./ClientSearchInput.module.css";

const MAX_SUGGESTIONS = 8;

const fold = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Name with the typed part in bold. */
function Highlight({ text, query }) {
  const i = fold(text).indexOf(fold(query));
  if (!query || i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <span className={styles.match}>{text.slice(i, i + query.length)}</span>
      {text.slice(i + query.length)}
    </>
  );
}

/**
 * Company picker that suggests as you type instead of listing every company.
 * `value` is the company id as a string ("" for none); `onChange` receives the new id.
 */
export default function ClientSearchInput({ clients, value, onChange, placeholder, noMatch }) {
  const selected = clients.find((c) => String(c.id) === String(value)) || null;
  const [query, setQuery] = useState(selected?.name || "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);

  // Show the chosen company's name once the list is loaded or the value changes.
  useEffect(() => {
    setQuery(selected?.name || "");
  }, [selected?.id, selected?.name]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
        setQuery(selected?.name || "");
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, selected?.name]);

  const suggestions = useMemo(() => {
    const q = fold(query.trim());
    if (!q || (selected && query === selected.name)) return [];
    const starts = [];
    const contains = [];
    for (const c of clients) {
      const name = fold(c.name);
      if (name.startsWith(q)) starts.push(c);
      else if (name.includes(q)) contains.push(c);
    }
    return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
  }, [clients, query, selected]);

  const pick = (client) => {
    onChange(client ? String(client.id) : "");
    setQuery(client?.name || "");
    setOpen(false);
  };

  const onKeyDown = (event) => {
    if (!open || !suggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(suggestions[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  const showList = open && query.trim() && !(selected && query === selected.name);

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <Input
        role="combobox"
        aria-expanded={Boolean(showList)}
        aria-autocomplete="list"
        autoComplete="off"
        value={query}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
          if (selected) onChange("");
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {selected ? (
        <button type="button" className={styles.clear} onClick={() => pick(null)} aria-label="×">
          <Icon icon="mdi:close" aria-hidden />
        </button>
      ) : null}
      {showList ? (
        <ul className={styles.list} role="listbox">
          {suggestions.length ? (
            suggestions.map((c, i) => (
              <li
                key={c.id}
                role="option"
                aria-selected={i === active}
                className={`${styles.option} ${i === active ? styles.active : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(c);
                }}
              >
                <Highlight text={c.name} query={query.trim()} />
              </li>
            ))
          ) : (
            <li className={styles.empty}>{noMatch}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
