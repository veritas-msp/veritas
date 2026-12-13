import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { fetchContacts } from "../../../api/clients/clients";
import { deleteClientFile } from "../../../api/clients/clientFiles";
import { getClientHardwareEquipment } from "../../../api/equipment/equipment";
import {
  fetchMonitoringDocuments,
  isMonitoringDocumentNameTaken,
  saveMonitoringDocument,
  updateMonitoringDocument,
} from "../../../api/supervision/monitoringDocuments";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import { uploadReportPdfToClientVault } from "../../../utils/clients/uploadReportToClientVault";
import { mapContactToPrimary } from "../../EnterprisesPage/enterpriseFormUtils";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import cyberStyles from "../../CybersecurityPage/CybersecuritePage.module.css";
import { exportBrandedReportPdfFromElement } from "../exportBrandedReportPdfFromElement";
import ReportEmailModal from "../ReportEmailModal";
import ReportValidationLayout, { ReportPreviewBlock } from "../ReportValidationLayout";
import shellStyles from "../ReportBuilderPlaceholder.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import CustomReportSaveModal from "../custom/CustomReportSaveModal";
import customStyles from "../custom/CustomReportBuilder.module.css";
import { getCustomReportCopy } from "../custom/customReportI18n";
import { isDuplicateSaveResult } from "../custom/customReportModel";
import styles from "./ParcReportBuilder.module.css";
import { getParcReportCopy } from "./parcReportI18n";
import {
  groupParcRows,
  matchesParcQuery,
  serializeParcSavePayload,
  toParcRow,
  visibleParcColumns,
} from "./parcReportModel";

function mapContacts(list) {
  return (Array.isArray(list) ? list : [])
    .map((contact) => {
      const mapped = mapContactToPrimary(contact);
      const name = [mapped.prenom, mapped.nom].filter(Boolean).join(" ").trim();
      return { name, email: String(mapped.email || "").trim() };
    })
    .filter((c) => c.email);
}

function ParcPreview({ groups, copy }) {
  const total = groups.reduce((sum, g) => sum + g.rows.length, 0);
  return (
    <>
      <ReportPreviewBlock title={copy.preview.summary}>
        <p className={styles.previewLead}>{interpolate(copy.preview.total, { count: total })}</p>
        <ul className={styles.summaryList}>
          {groups.map((group) => (
            <li key={group.category}>
              <strong>{group.rows.length}</strong> {copy.categories[group.category]}
            </li>
          ))}
        </ul>
      </ReportPreviewBlock>
      {groups.map((group) => {
        const columns = visibleParcColumns(group.rows);
        return (
          <ReportPreviewBlock
            key={group.category}
            title={`${copy.categories[group.category]} (${group.rows.length})`}
          >
            <table className={styles.previewTable}>
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col}>{copy.columns[col]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.id}>
                    {columns.map((col) => (
                      <td key={col}>{row[col] || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ReportPreviewBlock>
        );
      })}
    </>
  );
}

/**
 * Rapport de parc : l'entreprise est choisie dans l'assistant, on coche ici les matériels,
 * puis la validation produit l'inventaire (aperçu, PDF, e-mail, bibliothèque + coffre).
 */
export default function ParcReportBuilder({
  copy: pageCopy,
  client,
  onBack,
  onSaved,
  initialData = null,
  documentId = null,
  documentName = "",
  initialVaultFileId = null,
  initialVisibleToClient = false,
}) {
  const locale = useAppLocale();
  const code = pageCopy?.localeCode || locale;
  const copy = useMemo(() => getParcReportCopy(code), [code]);
  const customCopy = useMemo(() => getCustomReportCopy(code), [code]);
  const b = customCopy.builder;
  const clientId = client?.id ?? client?.uuid ?? null;
  const clientLabel = client?.name || client?.nom || "";

  const [stepIndex, setStepIndex] = useState(0);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(
    () => new Set((initialData?.selectedIds || []).map(String)),
  );
  const [saveName, setSaveName] = useState(documentName || "");
  const [saving, setSaving] = useState(false);
  const [savedDocuments, setSavedDocuments] = useState([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [contacts, setContacts] = useState([]);
  const [visibleToClient, setVisibleToClient] = useState(Boolean(initialVisibleToClient));
  const [vaultFileId, setVaultFileId] = useState(initialVaultFileId || null);
  const previewDocRef = useRef(null);

  useEffect(() => {
    if (!clientId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    getClientHardwareEquipment(clientId, { signal: controller.signal })
      .then((list) => {
        const live = (Array.isArray(list) ? list : []).map(toParcRow);
        // Un matériel supprimé depuis l'enregistrement reste dans le rapport rouvert.
        const liveIds = new Set(live.map((row) => row.id));
        const kept = (initialData?.rows || []).filter((row) => !liveIds.has(String(row.id)));
        setRows([...live, ...kept]);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setLoadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [clientId, initialData]);

  const filteredGroups = useMemo(
    () => groupParcRows(rows.filter((row) => matchesParcQuery(row, query))),
    [rows, query],
  );
  const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected]);
  const selectedGroups = useMemo(() => groupParcRows(selectedRows), [selectedRows]);

  const isValidation = stepIndex === 1;

  useEffect(() => {
    if (!isValidation) return undefined;
    if (!saveName.trim()) {
      setSaveName(
        [copy.title, clientLabel, new Date().toLocaleDateString("fr-FR").replace(/\//g, "-")]
          .filter(Boolean)
          .join(" - "),
      );
    }
    let cancelled = false;
    fetchMonitoringDocuments()
      .then((docs) => !cancelled && setSavedDocuments(Array.isArray(docs) ? docs : []))
      .catch(() => !cancelled && setSavedDocuments([]));
    return () => {
      cancelled = true;
    };
    // saveName volontairement absent : on ne pré-remplit qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isValidation, copy.title, clientLabel]);

  const nameConflict = useMemo(
    () =>
      Boolean(saveName.trim()) &&
      isMonitoringDocumentNameTaken(saveName, { excludeId: documentId, documents: savedDocuments }),
    [saveName, savedDocuments, documentId],
  );

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const setMany = (ids, on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  const visibleIds = filteredGroups.flatMap((g) => g.rows.map((r) => r.id));
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  const goGenerate = () => {
    if (!selectedRows.length) {
      toast.error(copy.select.noneSelected);
      return;
    }
    setStepIndex(1);
  };

  const fileBaseName = () => (saveName.trim() || copy.title).replace(/[\\/:*?"<>|]+/g, "-").trim();
  const buildPdfBlob = async (docName) => {
    if (!previewDocRef.current) throw new Error(b.pdfError);
    const blob = await exportBrandedReportPdfFromElement(previewDocRef.current, {
      asBlob: true,
      fileName: `${docName}.pdf`,
      documentTitle: docName,
    });
    if (!blob) throw new Error(b.pdfError);
    return blob;
  };
  const handleDownloadPdf = async () => {
    const name = fileBaseName();
    try {
      await exportBrandedReportPdfFromElement(previewDocRef.current, {
        fileName: `${name}.pdf`,
        documentTitle: name,
      });
    } catch (err) {
      console.warn("Export PDF rapport de parc:", err);
      toast.error(err?.message || b.pdfError);
    }
  };
  const openEmailModal = () => {
    setShowEmailModal(true);
    if (clientId && !contacts.length) {
      fetchContacts(clientId)
        .then((list) => setContacts(mapContacts(list)))
        .catch(() => {});
    }
  };
  const periodLabel = interpolate(copy.preview.generatedOn, {
    date: new Date().toLocaleDateString("fr-FR"),
  });

  const handleSave = async (forceOverwrite = false) => {
    const docName = saveName.trim();
    setSaving(true);
    try {
      const { config, data } = serializeParcSavePayload({ client, rows: selectedRows });
      const baseConfig = {
        ...config,
        vaultFileId: vaultFileId || null,
        visibleToClient: Boolean(visibleToClient),
      };
      const body = {
        name: docName,
        client_name: clientLabel || "—",
        report_period: periodLabel,
        config: baseConfig,
        data,
      };
      const result = documentId
        ? await updateMonitoringDocument(documentId, body)
        : await saveMonitoringDocument({ ...body, overwrite: forceOverwrite });
      if (!result?.success) {
        if (!documentId && !forceOverwrite && isDuplicateSaveResult(result)) {
          toast.warning(b.nameExists);
          setShowOverwriteConfirm(true);
          return;
        }
        toast.error(result?.error || result?.message || b.saveError);
        return;
      }
      let vaultOk = false;
      try {
        const blob = await buildPdfBlob(docName);
        if (vaultFileId) await deleteClientFile(vaultFileId).catch(() => {});
        const uploaded = await uploadReportPdfToClientVault({
          blob,
          fileName: docName,
          clientId,
          clientName: clientLabel,
          description: periodLabel,
          visibleToClient,
        });
        if (uploaded?.id) {
          vaultOk = true;
          setVaultFileId(uploaded.id);
          const docId = documentId || result.id;
          if (docId) {
            await updateMonitoringDocument(docId, {
              ...body,
              config: { ...baseConfig, vaultFileId: uploaded.id },
            });
          }
        }
      } catch (err) {
        console.error("Archivage coffre rapport de parc:", err);
      }
      if (vaultOk) toast.success(visibleToClient ? b.saveSuccessVisible : b.saveSuccessInternal);
      else toast.warn(b.saveVaultError);
      onSaved?.();
      onBack?.({ saved: true });
    } catch (err) {
      toast.error(err?.message || b.saveError);
    } finally {
      setSaving(false);
    }
  };
  const openSaveModal = () => {
    if (!saveName.trim()) {
      toast.error(b.saveName);
      return;
    }
    setShowSaveModal(true);
  };
  const confirmSave = () => {
    setShowSaveModal(false);
    if (!documentId && nameConflict) {
      setShowOverwriteConfirm(true);
      return;
    }
    handleSave(false);
  };

  const renderSelection = () => {
    if (loading) return <p className={styles.state}>{copy.select.loading}</p>;
    if (loadError) return <p className={styles.state}>{copy.select.loadError}</p>;
    if (!rows.length) return <p className={styles.state}>{copy.select.empty}</p>;
    return (
      <div className={styles.selectWrap}>
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Icon icon="mdi:magnify" aria-hidden />
            <input
              type="text"
              value={query}
              placeholder={copy.select.search}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={shellStyles.secondaryBtn}
            onClick={() => setMany(visibleIds, !allVisibleSelected)}
            disabled={!visibleIds.length}
          >
            <Icon
              icon={
                allVisibleSelected
                  ? "mdi:checkbox-blank-outline"
                  : "mdi:checkbox-multiple-marked-outline"
              }
              aria-hidden
            />
            {allVisibleSelected ? copy.select.selectNone : copy.select.selectAll}
          </button>
          <span className={styles.count}>
            {interpolate(copy.select.selectedCount, {
              count: selectedRows.length,
              total: rows.length,
            })}
          </span>
        </div>
        {!filteredGroups.length ? <p className={styles.state}>{copy.select.noMatch}</p> : null}
        {filteredGroups.map((group) => {
          const ids = group.rows.map((r) => r.id);
          const checkedCount = ids.filter((id) => selected.has(id)).length;
          const allChecked = checkedCount === ids.length;
          return (
            <section key={group.category} className={styles.group}>
              <label className={styles.groupHead}>
                <input
                  type="checkbox"
                  checked={allChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = checkedCount > 0 && !allChecked;
                  }}
                  onChange={() => setMany(ids, !allChecked)}
                />
                <span className={styles.groupTitle}>{copy.categories[group.category]}</span>
                <span className={styles.groupCount}>
                  {checkedCount}/{ids.length}
                </span>
              </label>
              <ul className={styles.items}>
                {group.rows.map((row) => (
                  <li key={row.id}>
                    <label
                      className={`${styles.item} ${selected.has(row.id) ? styles.itemOn : ""}`.trim()}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        onChange={() => toggle(row.id)}
                      />
                      <span className={styles.itemName}>{row.name}</span>
                      <span className={styles.itemMeta}>
                        {[row.model, row.ip, row.serial].filter(Boolean).join(" · ")}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  };

  const steps = [copy.steps.select, copy.steps.validation];

  return (
    <div className={cyberStyles.mspLayout}>
      <div className={`${cyberStyles.mspMain} ${customStyles.builderMain}`}>
        <div className={shellStyles.shell}>
          <div className={shellStyles.builderToolbar}>
            <div className={shellStyles.builderToolbarMeta}>
              <h1 className={shellStyles.builderToolbarTitle}>
                <Icon icon="mdi:clipboard-list-outline" aria-hidden /> {copy.title}
              </h1>
              <p className={shellStyles.builderToolbarSubtitle}>{clientLabel}</p>
            </div>
            <div className={shellStyles.heroActions}>
              <button type="button" className={shellStyles.heroBtn} onClick={onBack}>
                <Icon icon="mdi:arrow-left" aria-hidden />
                {pageCopy.wizard.backToSelection}
              </button>
            </div>
          </div>

          <div className={`${shellStyles.layout} ${customStyles.layout}`}>
            <aside
              className={`${shellStyles.stepNav} ${customStyles.stepNav}`}
              aria-label={pageCopy.wizard.stepNavAria}
            >
              <UiKitSlidingIndicator variant="none" className={shellStyles.stepNavIndicator} />
              {steps.map((label, index) => (
                <button
                  key={label}
                  type="button"
                  className={`${shellStyles.stepNavItem} ${index === stepIndex ? shellStyles.stepNavItemActive : ""} ${index < stepIndex ? shellStyles.stepNavItemDone : ""}`}
                  aria-current={index === stepIndex ? "step" : undefined}
                  onClick={() => (index === 0 ? setStepIndex(0) : goGenerate())}
                >
                  <span className={shellStyles.stepNavIndex}>{index + 1}</span>
                  <span className={shellStyles.stepNavLabel}>{label}</span>
                </button>
              ))}
            </aside>

            <section className={`${shellStyles.stepPanel} ${customStyles.stepPanel}`}>
              <div className={shellStyles.stepPanelHead}>
                <h2 className={shellStyles.stepPanelTitle}>{steps[stepIndex]}</h2>
                <span className={shellStyles.stepPanelMeta}>
                  {pageCopy.wizard.formatStepOf(stepIndex + 1, steps.length)}
                </span>
              </div>

              <div className={isValidation ? customStyles.validationBody : customStyles.formBody}>
                {isValidation ? (
                  <ReportValidationLayout
                    previewRef={previewDocRef}
                    previewClassName={customStyles.previewPortrait}
                    clientName={clientLabel}
                    periodLabel={periodLabel}
                    reportType="infrastructure"
                    reportLabel={copy.title}
                    actionsTitle={b.previewTitle}
                    saveNameLabel={b.saveNameLabel}
                    saveName={saveName}
                    onSaveNameChange={setSaveName}
                    nameConflict={nameConflict}
                    nameConflictMessage={b.nameExists}
                    downloadLabel={b.downloadPdf}
                    saveLabel={b.saveLibrary}
                    modifyLabel={b.modify}
                    saving={saving}
                    onDownload={handleDownloadPdf}
                    sendEmailLabel={b.sendEmail}
                    onSendEmail={openEmailModal}
                    onSave={openSaveModal}
                    onModify={() => setStepIndex(0)}
                  >
                    <ParcPreview groups={selectedGroups} copy={copy} />
                  </ReportValidationLayout>
                ) : (
                  renderSelection()
                )}
              </div>

              <div className={`${shellStyles.stepActions} ${customStyles.stepActions}`}>
                {isValidation ? (
                  <button type="button" className={shellStyles.secondaryBtn} onClick={onBack}>
                    {b.finish}
                  </button>
                ) : (
                  <>
                    <button type="button" className={shellStyles.secondaryBtn} onClick={onBack}>
                      <Icon icon="mdi:arrow-left" aria-hidden />
                      {pageCopy.wizard.back}
                    </button>
                    <button
                      type="button"
                      className={shellStyles.primaryBtn}
                      onClick={goGenerate}
                      disabled={loading || !selectedRows.length}
                    >
                      <Icon icon="mdi:file-chart-outline" aria-hidden />
                      {copy.select.generate}
                    </button>
                  </>
                )}
              </div>
            </section>
          </div>

          <ConfirmModal
            open={showOverwriteConfirm}
            title={b.overwriteTitle}
            message={b.overwriteMessage}
            confirmLabel={b.overwriteConfirm}
            cancelLabel={b.overwriteCancel}
            variant="danger"
            loading={saving}
            onConfirm={() => {
              setShowOverwriteConfirm(false);
              handleSave(true);
            }}
            onClose={() => !saving && setShowOverwriteConfirm(false)}
          />

          <ReportEmailModal
            open={showEmailModal}
            onClose={() => setShowEmailModal(false)}
            buildPdf={() => buildPdfBlob(fileBaseName())}
            fileName={`${fileBaseName()}.pdf`}
            defaultSubject={[copy.title, clientLabel].filter(Boolean).join(" · ")}
            defaultMessage={b.sendEmailMessage}
            suggestions={contacts.map((c) => ({
              email: c.email.toLowerCase(),
              label: c.name || c.email,
            }))}
          />

          <CustomReportSaveModal
            open={showSaveModal}
            eyebrow={copy.title}
            hasClient={Boolean(clientId)}
            copy={customCopy.saveModal}
            clientLabel={clientLabel}
            documentName={saveName}
            visibleToClient={visibleToClient}
            onVisibleToClientChange={setVisibleToClient}
            showTicketFollowUp={false}
            saving={saving}
            onClose={() => !saving && setShowSaveModal(false)}
            onConfirm={confirmSave}
          />
        </div>
      </div>
    </div>
  );
}
