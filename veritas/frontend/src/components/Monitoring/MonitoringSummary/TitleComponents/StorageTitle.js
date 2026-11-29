import React from "react";
import styles from "../MonitoringSummary.module.css";
import { ServerAltIcon } from "../../../Misc/Icons/AppIcons";
export default function StorageTitle() {
  return (
    <div id="stockage-section" className={styles.storageTitleWrapper}>
      <div>
        <h2 className={styles.storageSubTitle}>
          <ServerAltIcon size="2.5rem" />
          YOUR STORAGE
        </h2>
        <p className={styles.storageSubTitleDescription}>
          Topology and capacity of your storage by site
        </p>
      </div>
    </div>
  );
}
