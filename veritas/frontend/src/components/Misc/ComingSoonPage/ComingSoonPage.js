import { Icon } from "@iconify/react";
import { getVeritasCommercialLinks } from "../../../config/commercial";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import styles from "./ComingSoonPage.module.css";
import adminStyles from "../../AdminPage/AdminPanel.module.css";

const COMING_SOON_COPY = {
  fr: {
    proDescription:
      "Ce module fait partie de Veritas Pro. Consultez les tarifs pour débloquer toutes les fonctions.",
    pricing: "Voir Veritas Pro · tarifs",
    comingSoon: "Bientôt disponible",
  },
  en: {
    proDescription: "This module is part of Veritas Pro. See pricing to unlock every feature.",
    pricing: "See Veritas Pro · pricing",
    comingSoon: "Coming soon",
  },
  de: {
    proDescription:
      "Dieses Modul gehört zu Veritas Pro. Sehen Sie sich die Preise an, um alle Funktionen freizuschalten.",
    pricing: "Veritas Pro ansehen · Preise",
    comingSoon: "Demnächst verfügbar",
  },
  it: {
    proDescription:
      "Questo modulo fa parte di Veritas Pro. Consultate i prezzi per sbloccare tutte le funzioni.",
    pricing: "Vedi Veritas Pro · prezzi",
    comingSoon: "Presto disponibile",
  },
  es: {
    proDescription:
      "Este módulo forma parte de Veritas Pro. Consulte los precios para desbloquear todas las funciones.",
    pricing: "Ver Veritas Pro · precios",
    comingSoon: "Próximamente",
  },
};

export default function ComingSoonPage({
  title,
  description,
  icon = "mdi:lock-outline",
  showProPricing = false,
}) {
  const locale = useAppLocale();
  const copy = COMING_SOON_COPY[String(locale || "").slice(0, 2)] || COMING_SOON_COPY.en;
  const pricingUrl = getVeritasCommercialLinks().pricing;
  return (
    <div className={adminStyles.simpleLayout}>
      <div className={styles.wrapper}>
        <div className={styles.iconWrap}>
          <Icon icon={icon} className={styles.icon} />
        </div>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.description}>
          {description || (showProPricing ? copy.proDescription : "")}
        </p>
        {showProPricing ? (
          <a className={styles.cta} href={pricingUrl} target="_blank" rel="noopener noreferrer">
            {copy.pricing}
          </a>
        ) : (
          <span className={styles.badge}>{copy.comingSoon}</span>
        )}
      </div>
    </div>
  );
}
