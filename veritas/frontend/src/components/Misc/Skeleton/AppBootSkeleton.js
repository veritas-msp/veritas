import { SkeletonBone } from "./PageSkeleton";
import styles from "./AppBootSkeleton.module.css";

const NAV_GROUPS = [3, 3, 5, 4];

/**
 * Chargement de l'application (rechargement de la page, session en cours de vérification) :
 * même silhouette que l'appli — menu à gauche, carte à droite — pour que la page réelle
 * prenne sa place sans saut.
 */
export default function AppBootSkeleton() {
  return (
    <div className={styles.shell} role="status" aria-busy="true" aria-label="Chargement…">
      <aside className={styles.sidebar} aria-hidden>
        <SkeletonBone className={styles.logo} />
        {NAV_GROUPS.map((count, group) => (
          <div key={group} className={styles.navGroup}>
            {Array.from({ length: count }, (_, index) => (
              <div key={index} className={styles.navItem}>
                <SkeletonBone className={styles.navIcon} />
                <SkeletonBone
                  className={styles.navLabel}
                  style={{ width: `${55 + ((group * 3 + index * 7) % 30)}%` }}
                />
              </div>
            ))}
          </div>
        ))}
      </aside>
      <main className={styles.content} aria-hidden>
        <div className={styles.card}>
          <div className={styles.toolbar}>
            <SkeletonBone className={styles.toolbarPill} />
            <SkeletonBone className={styles.toolbarSearch} />
          </div>
          {Array.from({ length: 8 }, (_, index) => (
            <SkeletonBone key={index} className={styles.row} />
          ))}
        </div>
      </main>
    </div>
  );
}
