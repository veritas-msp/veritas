import { Icon } from "@iconify/react";
import AppVersion from "../Misc/AppVersion";
import SetupLanguageSwitcher from "./SetupLanguageSwitcher";
import SetupThemeSwitcher from "./SetupThemeSwitcher";
import styles from "./SetupAvailabilityScreen.module.css";
import { describeSetupFailure } from "./setupAvailability";
import { interpolate } from "./setupTranslations";

// Noto Emoji Animation, CC BY 4.0 — https://googlefonts.github.io/noto-emoji-animation/
const EMOJI_BY_REASON = { timeout: "/assets/emoji/alarm-clock.webp" };
const DEFAULT_EMOJI = "/assets/emoji/melting-face.webp";

export default function SetupAvailabilityScreen({
  diagnosis = { reason: "refused" },
  locale,
  onLocaleChange,
  theme = "light",
  onThemeChange,
  copy,
  onRetry,
  retrying = false,
}) {
  const { reason } = diagnosis;
  const message = copy.reasons?.[reason] || copy.reasons?.refused || {};
  const body = interpolate(message.body || "", { seconds: diagnosis.seconds });
  const detail = describeSetupFailure(diagnosis, copy, interpolate);
  const themeAria = theme === "dark" ? copy.themeUseLight : copy.themeUseDark;

  return (
    <div className={styles.shell} data-wizard-theme={theme}>
      <div className={styles.toolbar}>
        <div className={styles.brand}>
          <div className={styles.brandIcon} aria-hidden>
            V
          </div>
          <span className={styles.brandName}>Veritas</span>
          <AppVersion variant="dark" />
        </div>
        <div className={styles.tools}>
          {onThemeChange ? (
            <SetupThemeSwitcher theme={theme} onChange={onThemeChange} ariaLabel={themeAria} />
          ) : null}
          {onLocaleChange ? (
            <SetupLanguageSwitcher locale={locale} onChange={onLocaleChange} />
          ) : null}
        </div>
      </div>

      <main className={styles.main}>
        <div className={styles.card} role="alert">
          <div className={styles.emojiWrap} aria-hidden>
            <img
              className={styles.emoji}
              src={EMOJI_BY_REASON[reason] || DEFAULT_EMOJI}
              alt=""
              draggable={false}
            />
          </div>
          <h1 className={styles.title}>{message.title}</h1>
          <p className={styles.body}>{body}</p>
          {detail ? <code className={styles.detail}>{detail}</code> : null}
          <button type="button" className={styles.retryBtn} onClick={onRetry} disabled={retrying}>
            <Icon
              icon={retrying ? "mdi:loading" : "mdi:refresh"}
              className={retrying ? styles.spin : undefined}
              aria-hidden
            />
            {retrying ? copy.retrying : copy.retry}
          </button>
        </div>
      </main>
    </div>
  );
}
