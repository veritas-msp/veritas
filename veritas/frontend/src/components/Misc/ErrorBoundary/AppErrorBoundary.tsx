import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { reportError } from "../../../utils/errorReporting";
import styles from "./AppErrorBoundary.module.css";

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

const COPY = {
  fr: {
    title: "Une erreur est survenue",
    body: "Cette page n'a pas pu s'afficher. L'erreur a été signalée automatiquement.",
    reload: "Recharger la page",
    home: "Retour à l'accueil",
  },
  en: {
    title: "Something went wrong",
    body: "This page could not be displayed. The error has been reported automatically.",
    reload: "Reload the page",
    home: "Back to home",
  },
};

function copy() {
  const lang = (document.documentElement.lang || navigator.language || "fr").slice(0, 2);
  return lang === "fr" ? COPY.fr : COPY.en;
}

/**
 * Catches errors thrown while rendering, so a crashing component shows a message with a
 * way out instead of a blank page, and reports them.
 */
export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, { source: "react", componentStack: info.componentStack ?? undefined });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const t = copy();
    return (
      <div className={styles.wrap} role="alert">
        <div className={styles.card}>
          <h1 className={styles.title}>{t.title}</h1>
          <p className={styles.body}>{t.body}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => window.location.reload()}
            >
              {t.reload}
            </button>
            <a className={styles.secondary} href="/">
              {t.home}
            </a>
          </div>
        </div>
      </div>
    );
  }
}
