import { useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Badge, Btn, BtnIcon } from "../AdminUi";
import { interpolate } from "../adminRmmI18n";
import { downloadRmmAgentPackage, getRmmPublicApiBase } from "../../../api/rmm";
import styles from "./AdminRmm.module.css";

const ARCH_ORDER = { macos: ["arm64", "x64"], linux: ["x64", "arm64"] };

function CommandBlock({ label, command, copyLabel }) {
  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(command);
      toast.success(copyLabel.done);
    } catch {
      toast.error(copyLabel.error);
    }
  };
  return (
    <>
      <p className={styles.msiArgsLabel}>{label}</p>
      <div className={styles.commandBlock}>
        <pre className={styles.msiArgsCode}>{command}</pre>
        <BtnIcon icon="mdi:content-copy" title={copyLabel.action} onClick={copyCommand} />
      </div>
    </>
  );
}

/**
 * Linux / macOS (agents in preparation, not delivered yet): one-line install (curl | sudo sh),
 * package downloads, service commands.
 */
export default function RmmUnixDeployInstructions({ platformKey, copy, installerInfo }) {
  const unix = copy.deploy.unix;
  const [family, setFamily] = useState(platformKey === "linux" ? "serveurs" : "ordinateurs");
  const [downloading, setDownloading] = useState(null);
  const apiBase = useMemo(() => getRmmPublicApiBase(), []);
  const packages = useMemo(
    () =>
      (installerInfo?.packages || [])
        .filter((p) => p.platform === platformKey)
        .sort(
          (a, b) =>
            (ARCH_ORDER[platformKey] || []).indexOf(a.arch) -
            (ARCH_ORDER[platformKey] || []).indexOf(b.arch),
        ),
    [installerInfo, platformKey],
  );
  const version = packages[0]?.version || null;
  const title = copy.deploy.platforms[platformKey]?.title || platformKey;
  const installCommand =
    `curl -fsSL ${apiBase}/rmm/agent/install.sh | sudo sh -s -- \\\n` +
    `  --url ${apiBase} --token <token> --family ${family}`;
  const copyLabel = { action: unix.copy, done: unix.copied, error: unix.copyError };

  const download = async (pkg) => {
    setDownloading(pkg.arch);
    try {
      await downloadRmmAgentPackage(pkg.platform, pkg.arch, pkg.downloadName || pkg.file);
    } catch (err) {
      toast.error(err.message || copy.toast.downloadError);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <>
      <strong>{interpolate(unix.title, { platform: title })}</strong>
      {/* Only the Windows agent is delivered: Linux and macOS are still in preparation. */}
      <p className={styles.instructionsSoon}>{interpolate(unix.previewNotice, { platform: title })}</p>
      {packages.length === 0 ? (
        <p className={styles.msiUnavailable}>{unix.unavailable}</p>
      ) : (
        <div className={styles.instructionsDownloads}>
          {packages.map((pkg) => (
            <Btn
              key={pkg.arch}
              icon="mdi:download"
              variant="secondary"
              onClick={() => download(pkg)}
              disabled={Boolean(downloading)}
              title={pkg.sha256 ? `SHA-256 ${pkg.sha256}` : undefined}
            >
              {downloading === pkg.arch
                ? copy.common.downloading
                : interpolate(unix.download, { arch: unix.archNames[pkg.arch] || pkg.arch })}
            </Btn>
          ))}
          {version ? (
            <Badge variant="muted">
              {copy.common.build} {version}
            </Badge>
          ) : null}
        </div>
      )}

      <p className={styles.msiArgsIntro}>{unix.intro}</p>
      <div className={styles.unixFamilyRow}>
        <span>{unix.familyLabel}</span>
        <Btn
          size="sm"
          variant={family === "serveurs" ? "primary" : "secondary"}
          onClick={() => setFamily("serveurs")}
        >
          {unix.familyServer}
        </Btn>
        <Btn
          size="sm"
          variant={family === "ordinateurs" ? "primary" : "secondary"}
          onClick={() => setFamily("ordinateurs")}
        >
          {unix.familyComputer}
        </Btn>
      </div>
      <CommandBlock label={unix.installLabel} command={installCommand} copyLabel={copyLabel} />
      <p className={styles.msiArgsHint}>{unix.tokenHint}</p>
      <CommandBlock
        label={unix.statusLabel}
        command="sudo veritas-agent status"
        copyLabel={copyLabel}
      />
      <CommandBlock
        label={unix.uninstallLabel}
        command="sudo veritas-agent uninstall --purge"
        copyLabel={copyLabel}
      />
      <p className={styles.msiArgsHint}>
        {platformKey === "macos" ? unix.macHint : unix.linuxHint}
      </p>
    </>
  );
}
