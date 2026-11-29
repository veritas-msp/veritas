/**
 * Themed replacements for the browser's native dialogs, which ignore the theme:
 * - `await askText({ title, defaultValue })` instead of window.prompt(): the entered text,
 *   or null when cancelled (Escape, Cancel, click outside);
 * - `await askConfirm(message)` instead of window.confirm(): true when confirmed.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { JSX } from "react";
import { createRoot } from "react-dom/client";
import styles from "./askText.module.css";

export interface AskTextOptions {
  title: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  type?: "text" | "url" | "number";
  confirmLabel?: string;
  cancelLabel?: string;
}

function lang(): "fr" | "en" {
  return (document.documentElement.lang || navigator.language || "fr").startsWith("fr")
    ? "fr"
    : "en";
}

function TextDialog({
  options,
  onClose,
}: {
  options: AskTextOptions;
  onClose: (value: string | null) => void;
}) {
  const [value, setValue] = useState(options.defaultValue ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const fr = lang() === "fr";

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={styles.overlay}
      onMouseDown={(e) => e.target === e.currentTarget && onClose(null)}
    >
      <form
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          onClose(value);
        }}
      >
        <h2 id={titleId} className={styles.title}>
          {options.title}
        </h2>
        {options.label ? <label className={styles.label}>{options.label}</label> : null}
        <input
          ref={inputRef}
          className={styles.input}
          type={options.type ?? "text"}
          value={value}
          placeholder={options.placeholder}
          aria-labelledby={titleId}
          onChange={(event) => setValue(event.target.value)}
        />
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => onClose(null)}>
            {options.cancelLabel ?? (fr ? "Annuler" : "Cancel")}
          </button>
          <button type="submit" className={styles.primary}>
            {options.confirmLabel ?? "OK"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ConfirmDialog({
  message,
  danger,
  deletes,
  onClose,
}: {
  message: string;
  danger: boolean;
  deletes: boolean;
  onClose: (value: boolean) => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const fr = lang() === "fr";

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={styles.overlay}
      onMouseDown={(e) => e.target === e.currentTarget && onClose(false)}
    >
      <div className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className={styles.title}>
          {fr ? "Confirmation" : "Confirm"}
        </h2>
        <p className={styles.message}>{message}</p>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => onClose(false)}>
            {fr ? "Annuler" : "Cancel"}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={danger ? styles.danger : styles.primary}
            onClick={() => onClose(true)}
          >
            {deletes ? (fr ? "Supprimer" : "Delete") : fr ? "Confirmer" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

function mount<T>(render: (close: (value: T) => void) => JSX.Element): Promise<T> {
  return new Promise((resolve) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const previousFocus = document.activeElement as HTMLElement | null;
    const close = (value: T) => {
      root.unmount();
      container.remove();
      previousFocus?.focus?.();
      resolve(value);
    };
    root.render(render(close));
  });
}

const DESTRUCTIVE = /supprim|effac|purg|réinitialis|delete|remove|erase|reset/i;
const DELETES = /supprim|effac|delete|remove|erase/i;

/**
 * Themed replacement for window.confirm(): resolves true when the user confirms. The
 * confirm button is red for destructive actions, and reads "Supprimer" for a deletion.
 */
export function askConfirm(message: string, options: { danger?: boolean } = {}): Promise<boolean> {
  const text = String(message);
  const danger = options.danger ?? DESTRUCTIVE.test(text);
  return mount<boolean>((close) => (
    <ConfirmDialog
      message={text}
      danger={danger}
      deletes={danger && DELETES.test(text)}
      onClose={close}
    />
  ));
}

export function askText(options: AskTextOptions): Promise<string | null> {
  return mount<string | null>((close) => <TextDialog options={options} onClose={close} />);
}

/**
 * askText() for rich-text editors: the dialog takes the focus, which drops the editor's
 * selection; it is restored (and the editor refocused) before resolving, so that
 * document.execCommand("createLink" / "insertImage") applies where the user was.
 */
export async function askTextInEditor(options: AskTextOptions): Promise<string | null> {
  const selection = window.getSelection();
  const range = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const value = await askText(options);
  if (range) {
    const node = range.startContainer;
    const element = node instanceof Element ? node : node.parentElement;
    element?.closest<HTMLElement>("[contenteditable=true], [contenteditable='']")?.focus();
    const current = window.getSelection();
    current?.removeAllRanges();
    current?.addRange(range);
  }
  return value;
}
