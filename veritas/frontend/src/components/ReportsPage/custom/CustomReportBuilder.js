import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { fetchClientGeneral, fetchContacts } from "../../../api/clients/clients";
import { deleteClientFile, getDownloadUrl } from "../../../api/clients/clientFiles";
import {
  fetchMonitoringDocuments,
  isMonitoringDocumentNameTaken,
  saveMonitoringDocument,
  updateMonitoringDocument,
} from "../../../api/supervision/monitoringDocuments";
import { addTicketComment, fetchTickets } from "../../../api/tickets/tickets";
import { useAuthContext } from "../../../contexts/AuthContext";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import { uploadReportPdfToClientVault } from "../../../utils/clients/uploadReportToClientVault";
import { mapContactToPrimary } from "../../EnterprisesPage/enterpriseFormUtils";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import cyberStyles from "../../CybersecurityPage/CybersecuritePage.module.css";
import { exportBrandedReportPdfFromElement } from "../exportBrandedReportPdfFromElement";
import ReportEmailModal from "../ReportEmailModal";
import ReportValidationLayout from "../ReportValidationLayout";
import shellStyles from "../ReportBuilderPlaceholder.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import formStyles from "../reportBuilderForm.module.css";
import CustomReportPreview from "./CustomReportPreview";
import { CustomReportField } from "./CustomReportFields";
import CustomReportSaveModal from "./CustomReportSaveModal";
import styles from "./CustomReportBuilder.module.css";
import { getCustomReportCopy } from "./customReportI18n";
import {
  buildCustomReportPeriod,
  buildDefaultSaveName,
  buildInitialValues,
  findMissingRequiredField,
  findTemplateField,
  isDuplicateSaveResult,
  isSectionComplete,
  mergeValues,
  serializeCustomSavePayload,
  templateFields,
  visibleSections,
} from "./customReportModel";

function resolveTechnicianName(user) {
  if (!user || typeof user !== "object") return "";
  return (
    String(user.username || "").trim() ||
    String(user.profile?.display_name || user.profile?.displayName || "").trim() ||
    String(user.email || "").trim()
  );
}

function normalizeTicketList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.tickets)) return payload.tickets;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function resolveAbsoluteUrl(pathOrUrl) {
  const value = String(pathOrUrl || "").trim();
  if (!value || /^https?:\/\//i.test(value) || typeof window === "undefined") return value;
  try {
    return new URL(value, window.location.origin).href;
  } catch {
    return value;
  }
}

function mapContacts(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((contact) => {
      const mapped = mapContactToPrimary(contact);
      const name = [mapped.prenom, mapped.nom].filter(Boolean).join(" ").trim();
      const email = String(mapped.email || "").trim();
      return { id: contact.id ?? contact.uuid ?? email, name: name || email, email };
    })
    .filter((c) => c.name && c.id != null && !seen.has(String(c.id)) && seen.add(String(c.id)));
}

function mapSites(general) {
  const sites = Array.isArray(general?.sites) ? general.sites : [];
  const list = sites
    .map((site, index) => {
      const label = [site?.name || site?.nom, site?.address || site?.adresse]
        .map((part) => String(part || "").trim())
        .filter(Boolean)
        .join(" — ");
      return label ? { key: String(site?.id ?? index), label } : null;
    })
    .filter(Boolean);
  if (!list.length && general?.address) list.push({ key: "main", label: String(general.address) });
  return list;
}

/**
 * Saisie d'un rapport personnalisé : une étape par section du modèle, puis la validation
 * (aperçu, PDF, e-mail, enregistrement bibliothèque + coffre-fort + suivi du ticket).
 */
export default function CustomReportBuilder({
  copy: pageCopy,
  template,
  client = null,
  onBack,
  onSaved,
  initialValues = null,
  documentId = null,
  documentName = "",
  initialVaultFileId = null,
  initialVisibleToClient = false,
}) {
  const locale = useAppLocale();
  const { user } = useAuthContext() || {};
  const copy = useMemo(
    () => getCustomReportCopy(pageCopy?.localeCode || locale),
    [pageCopy?.localeCode, locale],
  );
  const b = copy.builder;
  const technicianName = useMemo(() => resolveTechnicianName(user), [user]);
  const fields = useMemo(() => templateFields(template), [template]);
  const clientField = useMemo(() => findTemplateField(template, "client"), [template]);
  const ticketField = useMemo(() => findTemplateField(template, "ticket"), [template]);
  const hasClient = Boolean(clientField);
  const clientId = hasClient ? (client?.id ?? client?.uuid ?? null) : null;
  const clientLabel = hasClient ? client?.name || client?.nom || "" : "";

  const [stepIndex, setStepIndex] = useState(0);
  const [values, setValues] = useState(() =>
    mergeValues(buildInitialValues(template, { client, technicianName }), initialValues),
  );
  // Étapes et champs affichés selon les conditions « Afficher si » du modèle.
  const sections = useMemo(() => visibleSections(template, values), [template, values]);
  const shownTemplate = useMemo(() => ({ ...template, sections }), [template, sections]);
  const steps = useMemo(
    () => [...sections.map((s, i) => s.title || `${i + 1}`), b.validationStep],
    [sections, b.validationStep],
  );
  const validationIndex = sections.length;
  const [sites, setSites] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [tickets, setTickets] = useState([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [saveName, setSaveName] = useState(documentName || "");
  const [saving, setSaving] = useState(false);
  const [savedDocuments, setSavedDocuments] = useState([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [visibleToClient, setVisibleToClient] = useState(Boolean(initialVisibleToClient));
  const [vaultFileId, setVaultFileId] = useState(initialVaultFileId || null);
  const previewDocRef = useRef(null);
  const saveNameInitializedRef = useRef(Boolean(documentName?.trim()));

  const needs = useMemo(() => {
    const types = new Set(fields.map((f) => f.type));
    return { site: types.has("site"), contact: types.has("contact"), ticket: types.has("ticket") };
  }, [fields]);

  // Le nom du technicien arrive parfois après le premier rendu (contexte d'authentification).
  useEffect(() => {
    if (!technicianName) return;
    setValues((prev) => {
      let changed = false;
      const next = { ...prev };
      fields.forEach((field) => {
        if (
          field.type === "technician" &&
          field.config?.defaultCurrentUser !== false &&
          !String(prev[field.id] || "").trim()
        ) {
          next[field.id] = technicianName;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [technicianName, fields]);

  useEffect(() => {
    if (!clientId || !needs.site) return undefined;
    let cancelled = false;
    fetchClientGeneral(clientId)
      .then((general) => {
        if (!cancelled) setSites(mapSites(general));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [clientId, needs.site]);

  useEffect(() => {
    if (!clientId || !needs.contact) return undefined;
    let cancelled = false;
    setContactsLoading(true);
    fetchContacts(clientId)
      .then((list) => {
        if (!cancelled) setContacts(mapContacts(list));
      })
      .catch(() => {
        if (!cancelled) setContacts([]);
      })
      .finally(() => {
        if (!cancelled) setContactsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, needs.contact]);

  useEffect(() => {
    if (!clientId || !needs.ticket) return undefined;
    let cancelled = false;
    setTicketsLoading(true);
    fetchTickets({ clientId, limit: 200, includeClosed: true, forLinking: true })
      .then((payload) => {
        if (!cancelled) setTickets(normalizeTicketList(payload));
      })
      .catch(() => {
        if (!cancelled) setTickets([]);
      })
      .finally(() => {
        if (!cancelled) setTicketsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, needs.ticket]);

  useEffect(() => {
    if (stepIndex !== validationIndex) return undefined;
    if (!saveNameInitializedRef.current && !documentId) {
      saveNameInitializedRef.current = true;
      setSaveName(buildDefaultSaveName(template?.label, clientLabel));
    }
    let cancelled = false;
    fetchMonitoringDocuments()
      .then((docs) => {
        if (!cancelled) setSavedDocuments(Array.isArray(docs) ? docs : []);
      })
      .catch(() => {
        if (!cancelled) setSavedDocuments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [stepIndex, validationIndex, documentId, template?.label, clientLabel]);

  // Une étape masquée par une condition ne doit pas laisser l'index hors limites.
  useEffect(() => {
    if (stepIndex > validationIndex) setStepIndex(validationIndex);
  }, [stepIndex, validationIndex]);

  const nameConflict = useMemo(() => {
    if (!saveName.trim()) return false;
    return isMonitoringDocumentNameTaken(saveName, {
      excludeId: documentId,
      documents: savedDocuments,
    });
  }, [saveName, savedDocuments, documentId]);

  const setFieldValue = (fieldId, value) => setValues((prev) => ({ ...prev, [fieldId]: value }));

  const firstMissing = () => {
    for (const section of sections) {
      const missing = findMissingRequiredField(section, values);
      if (missing) return { section, field: missing };
    }
    return null;
  };

  const alertMissing = (field) =>
    toast.error(interpolate(b.missingField, { label: field.label || "" }));

  const goNext = () => {
    if (stepIndex < validationIndex) {
      const missing = findMissingRequiredField(sections[stepIndex], values);
      if (missing) {
        alertMissing(missing);
        return;
      }
    }
    setStepIndex((i) => Math.min(validationIndex, i + 1));
  };

  const goBack = () => setStepIndex((i) => Math.max(0, i - 1));

  /** Contrôle global avant export / enregistrement : renvoie à l'étape incomplète. */
  const ensureComplete = () => {
    const missing = firstMissing();
    if (!missing) return true;
    alertMissing(missing.field);
    setStepIndex(sections.indexOf(missing.section));
    return false;
  };

  const linkedTicketValue = ticketField ? values[ticketField.id] : null;
  const linkedTicket = linkedTicketValue?.id
    ? {
        id: linkedTicketValue.id,
        ticket_number: linkedTicketValue.number || linkedTicketValue.id,
        title: linkedTicketValue.title || "",
      }
    : null;
  const postTicketFollowUp = Boolean(linkedTicket) && linkedTicketValue?.followUp !== false;

  const fileBaseName = () =>
    (saveName.trim() || template?.label || "rapport").replace(/[\\/:*?"<>|]+/g, "-").trim();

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
    if (!ensureComplete()) return;
    const name = fileBaseName();
    try {
      await exportBrandedReportPdfFromElement(previewDocRef.current, {
        fileName: `${name}.pdf`,
        documentTitle: name,
      });
    } catch (err) {
      console.warn("Export PDF rapport personnalisé:", err);
      toast.error(err?.message || b.pdfError);
    }
  };

  const emailSuggestions = useMemo(
    () =>
      contacts
        .filter((c) => c.email)
        .map((c) => ({ email: c.email.toLowerCase(), label: c.name || c.email })),
    [contacts],
  );

  const openEmailModal = () => {
    if (!ensureComplete()) return;
    setShowEmailModal(true);
    if (clientId && !contacts.length && !contactsLoading) {
      fetchContacts(clientId)
        .then((list) => setContacts(mapContacts(list)))
        .catch(() => {});
    }
  };

  const archiveToVault = async ({ docName, reportPeriod }) => {
    if (!clientId) return { skipped: true };
    try {
      const blob = await buildPdfBlob(docName);
      if (vaultFileId) {
        try {
          await deleteClientFile(vaultFileId);
        } catch (err) {
          console.warn("Impossible de supprimer l'ancien PDF du coffre:", err);
        }
      }
      const uploaded = await uploadReportPdfToClientVault({
        blob,
        fileName: docName,
        clientId,
        clientName: clientLabel,
        description: reportPeriod || "",
        visibleToClient,
      });
      return { success: true, file: uploaded };
    } catch (err) {
      console.error("Archivage coffre rapport personnalisé:", err);
      return { success: false, error: err?.message };
    }
  };

  const postFollowUp = async ({ docName, file }) => {
    if (!linkedTicket?.id || !file?.id) return { skipped: true };
    const number = String(linkedTicket.ticket_number || linkedTicket.id).replace(/^#/, "");
    const content = interpolate(b.ticketCommentHtml, {
      report: template?.label || "",
      url: resolveAbsoluteUrl(getDownloadUrl(file.id)),
      name: docName,
    });
    try {
      await addTicketComment(linkedTicket.id, content, false);
      return { success: true, number };
    } catch (err) {
      console.error("Suivi ticket rapport personnalisé:", err);
      return { success: false, number };
    }
  };

  const handleSave = async (forceOverwrite = false) => {
    const docName = saveName.trim();
    setSaving(true);
    try {
      const { config, data } = serializeCustomSavePayload({ template, client, values });
      const baseConfig = {
        ...config,
        vaultFileId: vaultFileId || null,
        visibleToClient: Boolean(visibleToClient),
      };
      const clientName = clientLabel || template?.label || "—";
      const reportPeriod = buildCustomReportPeriod(template, values);
      const body = {
        name: docName,
        client_name: clientName,
        report_period: reportPeriod,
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

      const vault = await archiveToVault({ docName, reportPeriod });
      if (vault.success && vault.file?.id) {
        setVaultFileId(vault.file.id);
        const docId = documentId || result.id;
        if (docId) {
          await updateMonitoringDocument(docId, {
            ...body,
            config: { ...baseConfig, vaultFileId: vault.file.id },
          });
        }
      }
      if (vault.success) {
        toast.success(visibleToClient ? b.saveSuccessVisible : b.saveSuccessInternal);
      } else if (!vault.skipped) {
        toast.warn(b.saveVaultError);
      } else {
        toast.success(b.saveSuccess);
      }

      if (postTicketFollowUp && vault.success && vault.file?.id) {
        const followUp = await postFollowUp({ docName, file: vault.file });
        if (followUp.success) {
          toast.success(interpolate(b.ticketFollowUpOk, { number: followUp.number }));
        } else if (!followUp.skipped) {
          toast.warn(b.ticketFollowUpError);
        }
      }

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
    if (!ensureComplete()) return;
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

  const fieldContext = {
    clientId,
    sites,
    contacts,
    contactsLoading,
    tickets,
    ticketsLoading,
  };

  const renderSection = (section) => {
    if (!section.fields.length) {
      return (
        <div className={formStyles.softPanel}>
          <p className={formStyles.softPanelHint}>{b.noFields}</p>
        </div>
      );
    }
    return (
      <div className={formStyles.formStack}>
        <section className={`${formStyles.sectionCard} ${formStyles.sectionCardFill}`.trim()}>
          {section.description ? (
            <header className={formStyles.sectionHead}>
              <p className={formStyles.sectionHint}>{section.description}</p>
            </header>
          ) : null}
          <div className={`${formStyles.formGrid} ${styles.customGrid}`.trim()}>
            {section.fields.map((field) => (
              <CustomReportField
                key={field.id}
                field={field}
                value={values[field.id]}
                onChange={(value) => setFieldValue(field.id, value)}
                copy={copy}
                context={fieldContext}
              />
            ))}
          </div>
        </section>
      </div>
    );
  };

  const renderValidation = () => (
    <ReportValidationLayout
      previewRef={previewDocRef}
      previewClassName={styles.previewPortrait}
      clientName={clientLabel || template?.label || ""}
      periodLabel={buildCustomReportPeriod(template, values)}
      reportType="custom"
      reportLabel={template?.label || ""}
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
      <CustomReportPreview template={shownTemplate} values={values} copy={copy} />
    </ReportValidationLayout>
  );

  const isValidation = stepIndex === validationIndex;

  return (
    <div className={cyberStyles.mspLayout}>
      <div className={`${cyberStyles.mspMain} ${styles.builderMain}`}>
        <div className={shellStyles.shell}>
          <div className={shellStyles.builderToolbar}>
            <div className={shellStyles.builderToolbarMeta}>
              <h1 className={shellStyles.builderToolbarTitle}>
                <Icon icon={template?.icon || "mdi:file-document-edit-outline"} aria-hidden />{" "}
                {template?.label}
              </h1>
              <p className={shellStyles.builderToolbarSubtitle}>
                {[clientLabel, template?.description].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className={shellStyles.heroActions}>
              <button type="button" className={shellStyles.heroBtn} onClick={onBack}>
                <Icon icon="mdi:arrow-left" aria-hidden />
                {pageCopy.wizard.backToSelection}
              </button>
            </div>
          </div>

          <div className={`${shellStyles.layout} ${styles.layout}`}>
            <aside
              className={`${shellStyles.stepNav} ${styles.stepNav}`}
              aria-label={pageCopy.wizard.stepNavAria}
            >
              <UiKitSlidingIndicator variant="none" className={shellStyles.stepNavIndicator} />
              {steps.map((label, index) => {
                const isActive = index === stepIndex;
                const isDone = index < stepIndex;
                const reachable =
                  index <= stepIndex ||
                  sections.slice(0, index).every((section) => isSectionComplete(section, values));
                return (
                  <button
                    key={`${index}-${label}`}
                    type="button"
                    className={`${shellStyles.stepNavItem} ${isActive ? shellStyles.stepNavItemActive : ""} ${isDone ? shellStyles.stepNavItemDone : ""}`}
                    aria-current={isActive ? "step" : undefined}
                    onClick={() => reachable && setStepIndex(index)}
                    disabled={!reachable}
                  >
                    <span className={shellStyles.stepNavIndex}>{index + 1}</span>
                    <span className={shellStyles.stepNavLabel}>{label}</span>
                  </button>
                );
              })}
            </aside>

            <section className={`${shellStyles.stepPanel} ${styles.stepPanel}`}>
              <div className={shellStyles.stepPanelHead}>
                <h2 className={shellStyles.stepPanelTitle}>{steps[stepIndex]}</h2>
                <span className={shellStyles.stepPanelMeta}>
                  {pageCopy.wizard.formatStepOf(stepIndex + 1, steps.length)}
                </span>
              </div>

              <div className={isValidation ? styles.validationBody : styles.formBody}>
                {isValidation ? renderValidation() : renderSection(sections[stepIndex])}
              </div>

              <div className={`${shellStyles.stepActions} ${styles.stepActions}`}>
                {isValidation ? (
                  <button type="button" className={shellStyles.secondaryBtn} onClick={onBack}>
                    {b.finish}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={shellStyles.secondaryBtn}
                      disabled={stepIndex === 0}
                      onClick={goBack}
                    >
                      <Icon icon="mdi:arrow-left" aria-hidden />
                      {pageCopy.wizard.back}
                    </button>
                    <button type="button" className={shellStyles.primaryBtn} onClick={goNext}>
                      {pageCopy.wizard.continue}
                      <Icon icon="mdi:arrow-right" aria-hidden />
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
            onClose={() => {
              if (!saving) setShowOverwriteConfirm(false);
            }}
          />

          <ReportEmailModal
            open={showEmailModal}
            onClose={() => setShowEmailModal(false)}
            buildPdf={() => buildPdfBlob(fileBaseName())}
            fileName={`${fileBaseName()}.pdf`}
            defaultSubject={[template?.label, clientLabel].filter(Boolean).join(" · ")}
            defaultMessage={b.sendEmailMessage}
            suggestions={emailSuggestions}
          />

          <CustomReportSaveModal
            open={showSaveModal}
            eyebrow={template?.label || ""}
            hasClient={Boolean(clientId)}
            copy={copy.saveModal}
            clientLabel={clientLabel}
            documentName={saveName}
            visibleToClient={visibleToClient}
            onVisibleToClientChange={setVisibleToClient}
            linkedTicket={linkedTicket}
            postTicketFollowUp={postTicketFollowUp}
            onPostTicketFollowUpChange={(value) =>
              ticketField &&
              setFieldValue(ticketField.id, { ...linkedTicketValue, followUp: Boolean(value) })
            }
            showTicketFollowUp={Boolean(ticketField && clientId)}
            saving={saving}
            onClose={() => !saving && setShowSaveModal(false)}
            onConfirm={confirmSave}
          />
        </div>
      </div>
    </div>
  );
}
