import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import ReportBrandingChrome from "../../ReportsPage/ReportBrandingChrome";
import { exportBrandedReportPdfFromElement } from "../../ReportsPage/exportBrandedReportPdfFromElement";
import { uploadReportPdfToClientVault } from "../../../utils/clients/uploadReportToClientVault";
import KpiReportDocument, {
  PAGE_HEIGHT_PX,
  PAGE_WIDTH_PX,
  paginateReport,
} from "./KpiReportDocument";
import { DOMAIN_ICON } from "./KpiOverview";
import { KPI_DOMAINS } from "./kpiInsights";
import styles from "./kpiStudio.module.css";

const TEMPLATES = ["executive", "client", "technical"];
const TEMPLATE_ICON = {
  executive: "mdi:briefcase-variant-outline",
  client: "mdi:handshake-outline",
  technical: "mdi:wrench-outline",
};
const TEMPLATE_DEFAULTS = {
  executive: { showFindings: true, showCharts: false, showComparison: true, showDetails: false },
  client: { showFindings: true, showCharts: true, showComparison: true, showDetails: true },
  technical: { showFindings: true, showCharts: true, showComparison: true, showDetails: true },
};

function sectionsFor(template, hasClient) {
  if (template === "client" || hasClient) return KPI_DOMAINS.filter((d) => d !== "reports");
  return [...KPI_DOMAINS];
}

export default function KpiReportStudio({
  open,
  onClose,
  data,
  hub,
  scores,
  findings,
  headline,
  t,
  locale,
  localeTag,
  periodText,
}) {
  const ts = t.studio;
  const clientName = hub?.filters?.clientName || "";
  const clientId = hub?.filters?.clientId || null;
  const [template, setTemplate] = useState(clientId ? "client" : "executive");
  const [title, setTitle] = useState(ts.defaultTitles[clientId ? "client" : "executive"]);
  const [titleTouched, setTitleTouched] = useState(false);
  const [sections, setSections] = useState(
    sectionsFor(clientId ? "client" : "executive", Boolean(clientId)),
  );
  const [opts, setOpts] = useState(TEMPLATE_DEFAULTS[clientId ? "client" : "executive"]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(null);
  const [pages, setPages] = useState(1);
  const docRef = useRef(null);

  const chooseTemplate = (key) => {
    setTemplate(key);
    setSections(sectionsFor(key, Boolean(clientId)));
    setOpts(TEMPLATE_DEFAULTS[key]);
    if (!titleTouched) setTitle(ts.defaultTitles[key]);
  };
  const toggleSection = (key) =>
    setSections((list) =>
      list.includes(key)
        ? list.filter((k) => k !== key)
        : KPI_DOMAINS.filter((k) => k === key || list.includes(k)),
    );

  const options = useMemo(
    () => ({ template, sections, title, comment, ...opts }),
    [template, sections, title, comment, opts],
  );

  // Pagination : rejouée à chaque changement de contenu ou de hauteur (logo chargé, polices…).
  useLayoutEffect(() => {
    if (!open) return undefined;
    const root = docRef.current;
    if (!root) return undefined;
    const run = () => {
      paginateReport(root);
      setPages(Math.max(1, Math.ceil(root.scrollHeight / PAGE_HEIGHT_PX)));
    };
    run();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    });
    observer.observe(root);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [open, options]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const fileName = () =>
    `${(title || ts.label).trim()}${clientName ? ` - ${clientName}` : ""}`.replace(
      /[\\/:*?"<>|]+/g,
      "-",
    );

  const download = async () => {
    setBusy("pdf");
    try {
      paginateReport(docRef.current);
      await exportBrandedReportPdfFromElement(docRef.current, {
        fileName: `${fileName()}.pdf`,
        documentTitle: title,
      });
      toast.success(ts.pdfReady);
    } catch (err) {
      console.warn("KPI report PDF:", err);
      toast.error(ts.pdfError);
    } finally {
      setBusy(null);
    }
  };

  const archive = async () => {
    if (!clientId) return;
    setBusy("vault");
    try {
      paginateReport(docRef.current);
      const blob = await exportBrandedReportPdfFromElement(docRef.current, {
        asBlob: true,
        fileName: `${fileName()}.pdf`,
        documentTitle: title,
      });
      const uploaded = await uploadReportPdfToClientVault({
        blob,
        fileName: fileName(),
        clientId,
        clientName,
        description: periodText,
        visibleToClient: false,
      });
      if (uploaded?.id) toast.success(ts.archived);
      else toast.error(ts.archiveError);
    } catch (err) {
      console.warn("KPI report vault:", err);
      toast.error(ts.archiveError);
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={ts.title}>
      <div className={styles.shell}>
        <aside className={styles.side}>
          <header className={styles.sideHead}>
            <div>
              <h2>{ts.title}</h2>
              <p>{ts.subtitle}</p>
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onClose}
              aria-label={ts.close}
              disabled={Boolean(busy)}
            >
              <Icon icon="mdi:close" aria-hidden />
            </button>
          </header>
          <div className={styles.sideBody}>
            <div className={styles.group}>
              <span className={styles.groupLabel}>{ts.template}</span>
              {TEMPLATES.map((key) => {
                const disabled = key === "client" && !clientId;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={disabled}
                    className={`${styles.templateBtn} ${template === key ? styles.templateActive : ""}`}
                    onClick={() => chooseTemplate(key)}
                    title={disabled ? ts.clientHint : undefined}
                  >
                    <Icon icon={TEMPLATE_ICON[key]} aria-hidden />
                    <span>
                      <strong>{ts.templates[key].label}</strong>
                      <small>{disabled ? ts.clientHint : ts.templates[key].hint}</small>
                    </span>
                  </button>
                );
              })}
            </div>
            <label className={styles.group}>
              <span className={styles.groupLabel}>{ts.docTitle}</span>
              <input
                className={styles.input}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleTouched(true);
                }}
              />
            </label>
            <div className={styles.group}>
              <span className={styles.groupLabel}>{ts.sections}</span>
              <div className={styles.chips}>
                {KPI_DOMAINS.filter(
                  (d) => !(d === "reports" && (template === "client" || clientId)),
                ).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`${styles.chip} ${sections.includes(d) ? styles.chipOn : ""}`}
                    onClick={() => toggleSection(d)}
                    aria-pressed={sections.includes(d)}
                  >
                    <Icon icon={DOMAIN_ICON[d]} aria-hidden />
                    {t.domains[d]}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.group}>
              <span className={styles.groupLabel}>{ts.options}</span>
              {[
                ["showFindings", ts.optFindings],
                ["showCharts", ts.optCharts],
                ["showComparison", ts.optComparison],
                ["showDetails", ts.optDetails],
              ].map(([key, label]) => (
                <label key={key} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={Boolean(opts[key])}
                    onChange={(e) => setOpts((o) => ({ ...o, [key]: e.target.checked }))}
                  />
                  {label}
                </label>
              ))}
            </div>
            <label className={styles.group}>
              <span className={styles.groupLabel}>{ts.comment}</span>
              <textarea
                className={styles.input}
                rows={4}
                value={comment}
                placeholder={ts.commentPlaceholder}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          </div>
          <footer className={styles.sideFoot}>
            <button
              type="button"
              className={styles.primary}
              onClick={download}
              disabled={Boolean(busy) || !sections.length}
            >
              <Icon
                icon={busy === "pdf" ? "mdi:loading" : "mdi:file-pdf-box"}
                className={busy === "pdf" ? styles.spin : ""}
                aria-hidden
              />
              {busy === "pdf" ? ts.generating : ts.download}
            </button>
            {clientId ? (
              <button
                type="button"
                className={styles.secondary}
                onClick={archive}
                disabled={Boolean(busy) || !sections.length}
              >
                <Icon
                  icon={busy === "vault" ? "mdi:loading" : "mdi:safe-square-outline"}
                  className={busy === "vault" ? styles.spin : ""}
                  aria-hidden
                />
                {ts.archive}
              </button>
            ) : null}
          </footer>
        </aside>
        <main className={styles.previewArea}>
          <div className={styles.previewHead}>
            <Icon icon="mdi:eye-outline" aria-hidden /> {ts.preview}
            <span>
              · {pages} {ts.pages}
            </span>
          </div>
          <div className={styles.paper} style={{ width: PAGE_WIDTH_PX }}>
            {Array.from({ length: Math.max(0, pages - 1) }, (_, i) => (
              <div
                key={i}
                className={styles.pageBreak}
                style={{ top: (i + 1) * PAGE_HEIGHT_PX }}
                aria-hidden
              >
                <span>{i + 2}</span>
              </div>
            ))}
            <ReportBrandingChrome
              ref={docRef}
              clientName={clientName || ts.scopeAll}
              periodLabel={periodText}
              reportLabel={ts.label}
            >
              <KpiReportDocument
                data={data}
                hub={hub}
                scores={scores}
                findings={findings}
                headline={headline}
                t={t}
                locale={locale}
                localeTag={localeTag}
                options={options}
                periodText={periodText}
              />
            </ReportBrandingChrome>
          </div>
        </main>
      </div>
    </div>,
    document.body,
  );
}
