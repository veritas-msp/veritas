import { Icon } from "@iconify/react";
import styles from "./AntivirusMspDashboard.module.css";

/** Solution column of the antivirus, antispam and backup lists: logo + name (+ subtitle). */
export default function MspSolutionCell({ label, subtitle, image, icon }) {
  return (
    <div className={styles.solutionCell}>
      {image ? (
        <img src={image} alt="" className={styles.solutionLogo} />
      ) : icon ? (
        <Icon icon={icon} className={styles.solutionLogoIcon} aria-hidden />
      ) : null}
      <div className={styles.solutionText}>
        <span className={styles.cellName} title={label}>
          {label}
        </span>
        {subtitle ? (
          <span className={styles.cellSub} title={subtitle}>
            {subtitle}
          </span>
        ) : null}
      </div>
    </div>
  );
}
