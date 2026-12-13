import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { UiKitButton, uiKitLayoutsStyles as kit, useFinderNavIndicator } from "../../UiKit";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import exclusionStyles from "./TicketExclusionModal.module.css";
import modalStyles from "./TicketResolveModal.module.css";
import SuggestionAutocomplete from "../../shared/SuggestionAutocomplete/SuggestionAutocomplete";
import ProFeatureBadge from "../../Misc/ProFeature/ProFeatureBadge";
import { fetchSolutionCatalog } from "../../../api/tickets/tickets";
import { interpolate } from "../../../i18n/translate";
import {
  getCanonicalSolutionCatalogLabel,
  getLocalizedSolutionCatalogLabel,
  localizeSolutionCatalogOptions,
} from "../solutionCatalogI18n";
import {
  buildSupportCreditDebitsPayload,
  getTotalResolveCreditDebit,
  getUsableSupportCreditPacks,
} from "../ticketClientSummaryUtils";
const SECTION_ORDER = ["solution", "credits"];
function clampCreditAmount(value, max = 999) {
  const parsed = Math.floor(Number(value) || 0);
  if (parsed < 0) return 0;
  if (Number.isFinite(max) && max >= 0) return Math.min(parsed, max);
  return parsed;
}

function CreditAmountStepper({ value, min = 0, max = 999, disabled = false, ariaLabel, onChange }) {
  const current = clampCreditAmount(value, max);
  const bump = (delta) => {
    if (disabled) return;
    onChange?.(clampCreditAmount(current + delta, max));
  };
  return (
    <div className={modalStyles.creditStepper}>
      <input
        type="number"
        className={modalStyles.creditAmountInput}
        min={min}
        max={max}
        value={current}
        onChange={(e) => onChange?.(clampCreditAmount(e.target.value, max))}
        disabled={disabled}
        aria-label={ariaLabel}
      />
      <div className={modalStyles.creditStepperBtns}>
        <button
          type="button"
          className={modalStyles.creditStepperBtn}
          onClick={() => bump(1)}
          disabled={disabled || current >= max}
          aria-label="+"
        >
          <Icon icon="mdi:chevron-up" aria-hidden />
        </button>
        <button
          type="button"
          className={modalStyles.creditStepperBtn}
          onClick={() => bump(-1)}
          disabled={disabled || current <= min}
          aria-label="-"
        >
          <Icon icon="mdi:chevron-down" aria-hidden />
        </button>
      </div>
    </div>
  );
}
export default function TicketResolveModal({
  open,
  ticket,
  copy,
  locale = "fr",
  saving = false,
  creditEnabled = false,
  onCreditEnabledChange,
  creditAmounts = {},
  onCreditAmountsChange,
  creditsProLocked = false,
  onCreditsProClick,
  supportCredit = null,
  supportCreditBalance = 0,
  hasPendingReply = false,
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState("");
  const [interventionType, setInterventionType] = useState("");
  const [actionType, setActionType] = useState("");
  const [requestClientValidation, setRequestClientValidation] = useState(true);
  const [interventionOptions, setInterventionOptions] = useState([]);
  const [actionOptions, setActionOptions] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [activeSection, setActiveSection] = useState("solution");
  const [perPackAmount, setPerPackAmount] = useState(0);
  const { trackRef: navTrackRef, indicator: navIndicator } = useFinderNavIndicator([
    activeSection,
    open,
  ]);
  const localizedInterventionOptions = useMemo(
    () => localizeSolutionCatalogOptions(interventionOptions, locale),
    [interventionOptions, locale],
  );
  const filteredActionOptions = useMemo(() => {
    const selected = String(interventionType || "").trim();
    if (!selected) return [];
    const selectedCanonical = getCanonicalSolutionCatalogLabel(selected);
    const selectedLocalized = getLocalizedSolutionCatalogLabel(selected, locale);
    return (actionOptions || []).filter((option) => {
      const link = String(option?.intervention || "").trim();
      if (!link) return true;
      return (
        link === selected ||
        getCanonicalSolutionCatalogLabel(link) === selectedCanonical ||
        getLocalizedSolutionCatalogLabel(link, locale) === selected ||
        getLocalizedSolutionCatalogLabel(link, locale) === selectedLocalized
      );
    });
  }, [actionOptions, interventionType, locale]);
  const localizedActionOptions = useMemo(
    () => localizeSolutionCatalogOptions(filteredActionOptions, locale),
    [filteredActionOptions, locale],
  );
  const visibleSections = useMemo(() => {
    return SECTION_ORDER.map((id) => ({
      id,
      ...copy.sections?.[id],
    })).filter((section) => section.label);
  }, [copy.sections]);
  const usablePacks = useMemo(
    () => getUsableSupportCreditPacks(supportCredit?.packs),
    [supportCredit?.packs],
  );
  const creditBalance = Number(supportCreditBalance || 0);
  const creditEligible = supportCredit?.eligible === true;
  const creditConsumed = supportCredit?.consumed === true;
  const totalDebited = Number(supportCredit?.totalDebited || 0);
  const canConfigureCredits =
    creditEligible &&
    !creditConsumed &&
    !creditsProLocked &&
    (usablePacks.length > 0 || creditBalance > 0);
  const plannedDebitTotal = useMemo(
    () => (creditEnabled ? getTotalResolveCreditDebit(creditAmounts, supportCredit?.packs) : 0),
    [creditEnabled, creditAmounts, supportCredit?.packs],
  );
  const handleSectionClick = (sectionId) => {
    if (sectionId === "credits" && creditsProLocked) {
      onCreditsProClick?.();
      return;
    }
    setActiveSection(sectionId);
  };
  const solutionIncomplete = !reason.trim() || !interventionType.trim() || !actionType.trim();
  useEffect(() => {
    if (!open) return;
    setReason("");
    setInterventionType("");
    setActionType("");
    setRequestClientValidation(true);
    setActiveSection("solution");
    setPerPackAmount(0);
  }, [open]);
  useEffect(() => {
    if (!interventionType.trim()) {
      if (actionType) setActionType("");
      return;
    }
    if (!actionType.trim()) return;
    const selectedCanonical = getCanonicalSolutionCatalogLabel(actionType.trim());
    const stillValid = localizedActionOptions.some((option) => {
      const opt = String(option || "").trim();
      return (
        opt === actionType.trim() || getCanonicalSolutionCatalogLabel(opt) === selectedCanonical
      );
    });
    if (!stillValid) setActionType("");
  }, [interventionType, localizedActionOptions, actionType]);
  useEffect(() => {
    if (!visibleSections.some((section) => section.id === activeSection)) {
      setActiveSection(visibleSections[0]?.id || "solution");
    }
  }, [visibleSections, activeSection]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadCatalog = async () => {
      setLoadingCatalog(true);
      try {
        const [interventions, actions] = await Promise.all([
          fetchSolutionCatalog({
            category: "intervention",
          }),
          fetchSolutionCatalog({
            category: "action",
          }),
        ]);
        if (cancelled) return;
        setInterventionOptions(Array.isArray(interventions) ? interventions : []);
        setActionOptions(Array.isArray(actions) ? actions : []);
      } catch {
        if (!cancelled) {
          setInterventionOptions([]);
          setActionOptions([]);
        }
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    };
    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, saving, onClose]);
  const applyPerPackAmount = (nextValue) => {
    const amount = clampCreditAmount(nextValue);
    setPerPackAmount(amount);
    if (usablePacks.length === 0) {
      onCreditAmountsChange?.({
        __legacy: amount,
      });
      return;
    }
    const nextAmounts = {};
    usablePacks.forEach((pack) => {
      nextAmounts[pack.id] = Math.min(amount, Number(pack.remaining_amount) || 0);
    });
    onCreditAmountsChange?.(nextAmounts);
  };
  const updatePackAmount = (packId, value, maxRemaining) => {
    onCreditAmountsChange?.({
      ...creditAmounts,
      [packId]: clampCreditAmount(value, maxRemaining),
    });
  };
  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    const supportCreditDebits = creditEnabled
      ? buildSupportCreditDebitsPayload(creditAmounts, supportCredit?.packs)
      : [];
    onConfirm?.({
      reason: reason.trim(),
      interventionType: getCanonicalSolutionCatalogLabel(interventionType.trim()),
      actionType: getCanonicalSolutionCatalogLabel(actionType.trim()),
      consumeSupportCredit: supportCreditDebits.length > 0,
      supportCreditDebits,
      skipClientValidation: !requestClientValidation,
    });
  };
  if (!open || !ticket || !copy) return null;
  const ticketNumber = ticket.ticket_number || ticket.id || "-";
  const ticketTitle = ticket.title || copy.untitledTicket;
  const canSubmit =
    Boolean(reason.trim()) &&
    Boolean(interventionType.trim()) &&
    Boolean(actionType.trim()) &&
    !saving;
  const confirmLabel = requestClientValidation
    ? saving
      ? copy.confirming
      : copy.confirm
    : saving
      ? copy.confirmingClose || copy.confirming
      : copy.confirmClose || copy.confirm;
  const creditAvailableLabel =
    creditBalance === 1
      ? interpolate(copy.creditAvailable, {
          count: creditBalance,
        })
      : interpolate(copy.creditAvailablePlural, {
          count: creditBalance,
        });
  const creditConsumedLabel = interpolate(copy.creditConsumed, {
    count: totalDebited > 0 ? totalDebited : 1,
  });
  const activeMeta = visibleSections.find((section) => section.id === activeSection);
  return createPortal(
    <div className={layout.overlay} onClick={saving ? undefined : onClose} role="presentation">
      <div
        className={`${layout.shell} ${modalStyles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-resolve-modal-title"
      >
        <div className={layout.accentBar} aria-hidden />
        <header className={layout.header}>
          <div className={layout.headerMain}>
            <div className={layout.headerIconWrap} aria-hidden>
              <Icon icon="mdi:check-circle-outline" />
            </div>
            <div className={layout.headerText}>
              <p className={layout.eyebrow}>{copy.eyebrow}</p>
              <h2 className={layout.title} id="ticket-resolve-modal-title">
                {copy.title}
              </h2>
              <p className={layout.subtitle}>{copy.subtitle}</p>
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={layout.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label={copy.closeAria}
            icon="mdi:close"
          />
        </header>

        <form className={modalStyles.form} onSubmit={handleSubmit}>
          <div className={layout.body}>
            <aside className={`${kit.finderSidebar} ${layout.modalNav}`} aria-label={copy.navAria}>
              <nav
                ref={navTrackRef}
                className={`${kit.finderPrimary} ${kit.finderPrimaryAnimated} ${layout.modalNavTrack}`}
              >
                {navIndicator.ready ? (
                  <div
                    className={kit.finderNavIndicator}
                    style={{
                      transform: `translate3d(0, ${navIndicator.top}px, 0)`,
                      height: navIndicator.height,
                    }}
                    aria-hidden
                  />
                ) : null}
                {visibleSections.map((section) => {
                  const isCreditsLocked = section.id === "credits" && creditsProLocked;
                  const active = activeSection === section.id && !isCreditsLocked;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      className={`${kit.finderItem} ${kit.finderItemRich} ${active ? kit.finderItemActive : ""} ${isCreditsLocked ? modalStyles.navItemProLocked : ""}`}
                      onClick={() => handleSectionClick(section.id)}
                      aria-current={active ? "page" : undefined}
                      aria-disabled={isCreditsLocked || undefined}
                    >
                      <Icon
                        icon={section.icon || "mdi:circle-outline"}
                        className={kit.finderItemIcon}
                        aria-hidden
                      />
                      <span className={kit.finderItemStack}>
                        <span
                          className={`${kit.finderItemLabel}${section.id === "solution" && solutionIncomplete ? ` ${layout.navItemLabelRequired}` : ""}`}
                        >
                          <span className={modalStyles.navItemLabelRow}>
                            {section.label}
                            {isCreditsLocked ? (
                              <ProFeatureBadge
                                variant="inline"
                                className={modalStyles.navItemProBadge}
                              />
                            ) : null}
                          </span>
                        </span>
                        {section.description ? (
                          <span className={kit.finderItemDesc}>{section.description}</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </aside>

            <div className={`${layout.content} ${modalStyles.content}`} key={activeSection}>
              <div className={`${kit.contentFadeUp} ${modalStyles.contentScroll}`}>
                <div
                  className={`${exclusionStyles.ticketContextCard} ${modalStyles.ticketContextCard}`}
                >
                  <div className={exclusionStyles.ticketContextIcon} aria-hidden>
                    <Icon icon="mdi:ticket-confirmation-outline" />
                  </div>
                  <div className={exclusionStyles.ticketContextText}>
                    <div className={exclusionStyles.ticketContextLabel}>{copy.ticketLabel}</div>
                    <div
                      className={`${exclusionStyles.ticketContextTitle} ${modalStyles.ticketContextTitle}`}
                    >
                      #{ticketNumber} · {ticketTitle}
                    </div>
                  </div>
                </div>

                {hasPendingReply ? (
                  <div className={modalStyles.pendingReplyBanner}>
                    <Icon icon="mdi:message-reply-text-outline" aria-hidden />
                    <span>{copy.pendingReplyHint}</span>
                  </div>
                ) : null}

                <div className={`${layout.sectionHead} ${modalStyles.sectionHead}`}>
                  <h3 className={layout.sectionTitle}>{activeMeta?.label}</h3>
                  <p className={layout.sectionDesc}>{activeMeta?.description}</p>
                </div>

                {activeSection === "solution" ? (
                  <>
                    <div className={modalStyles.infoBanner}>
                      <Icon icon="mdi:information-outline" aria-hidden />
                      <span>{copy.infoBanner}</span>
                    </div>

                    <div className={modalStyles.catalogGrid}>
                      <SuggestionAutocomplete
                        id="ticket-resolve-intervention"
                        label={copy.interventionLabel}
                        required
                        placeholder={copy.interventionPlaceholder}
                        value={interventionType}
                        options={localizedInterventionOptions}
                        disabled={saving || loadingCatalog}
                        onChange={(value) => {
                          setInterventionType(value);
                          setActionType("");
                        }}
                        emptyMessage={loadingCatalog ? copy.loading : copy.interventionEmpty}
                      />
                      <SuggestionAutocomplete
                        id="ticket-resolve-action"
                        label={copy.actionLabel}
                        required
                        placeholder={copy.actionPlaceholder}
                        value={actionType}
                        options={localizedActionOptions}
                        disabled={saving || loadingCatalog || !interventionType.trim()}
                        onChange={setActionType}
                        emptyMessage={
                          loadingCatalog
                            ? copy.loading
                            : !interventionType.trim()
                              ? copy.interventionEmpty
                              : copy.actionEmpty
                        }
                      />
                    </div>

                    <div className={layout.field}>
                      <label
                        className={`${layout.label} ${layout.labelRequired}`}
                        htmlFor="ticket-resolve-reason"
                      >
                        {copy.reasonLabel}
                      </label>
                      <textarea
                        id="ticket-resolve-reason"
                        className={layout.input}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={copy.reasonPlaceholder}
                        rows={5}
                        maxLength={4000}
                        disabled={saving}
                        style={{
                          resize: "vertical",
                          minHeight: "6.5rem",
                        }}
                      />
                    </div>

                    <div className={modalStyles.validationCard}>
                      <label className={modalStyles.validationOption}>
                        <input
                          type="checkbox"
                          checked={requestClientValidation}
                          onChange={(e) => setRequestClientValidation(e.target.checked)}
                          disabled={saving}
                        />
                        <span>
                          {copy.requestClientValidation ||
                            "Demander la validation client (portail)"}
                        </span>
                      </label>
                      <p className={modalStyles.validationHint}>
                        {requestClientValidation
                          ? copy.requestClientValidationHint || copy.subtitle
                          : copy.skipClientValidationHint ||
                            "Le ticket sera résolu et clos immédiatement, sans attente de validation client."}
                      </p>
                    </div>
                  </>
                ) : null}

                {activeSection === "credits" && !creditsProLocked ? (
                  <div className={modalStyles.creditPanel}>
                    <div className={modalStyles.creditBalanceRow}>
                      <Icon icon="mdi:ticket-confirmation-outline" aria-hidden />
                      <span>
                        {creditConsumed
                          ? creditConsumedLabel
                          : creditBalance > 0
                            ? creditAvailableLabel
                            : copy.noCreditHint}
                      </span>
                    </div>

                    {canConfigureCredits ? (
                      <>
                        <label className={modalStyles.creditOption}>
                          <input
                            type="checkbox"
                            checked={creditEnabled}
                            onChange={(e) => onCreditEnabledChange?.(e.target.checked)}
                            disabled={saving}
                          />
                          <span>
                            {usablePacks.length > 0 ? copy.consumeCredit : copy.consumeCreditLegacy}
                          </span>
                        </label>

                        {creditEnabled ? (
                          <div className={modalStyles.creditFields}>
                            <div className={modalStyles.creditBulkRow}>
                              <div className={modalStyles.creditBulkText}>
                                <span className={modalStyles.creditBulkLabel}>
                                  {copy.creditPerPackLabel}
                                </span>
                                <span className={modalStyles.creditBulkHint}>
                                  {copy.creditPerPackHint}
                                </span>
                              </div>
                              <CreditAmountStepper
                                value={perPackAmount}
                                max={999}
                                disabled={saving}
                                ariaLabel={copy.creditPerPackLabel}
                                onChange={applyPerPackAmount}
                              />
                            </div>

                            {usablePacks.length > 0 ? (
                              <div className={modalStyles.creditPackList}>
                                {usablePacks.map((pack) => {
                                  const packId = pack.id;
                                  const remaining = Number(pack.remaining_amount) || 0;
                                  const label =
                                    pack.label || `Carnet #${String(packId).slice(0, 8)}`;
                                  return (
                                    <div key={packId} className={modalStyles.creditPackRow}>
                                      <div className={modalStyles.creditPackMeta}>
                                        <span className={modalStyles.creditPackLabel}>{label}</span>
                                        <span className={modalStyles.creditPackRemaining}>
                                          {interpolate(copy.creditPackRemaining, {
                                            count: remaining,
                                          })}
                                        </span>
                                      </div>
                                      <CreditAmountStepper
                                        value={creditAmounts[packId] ?? 0}
                                        max={remaining}
                                        disabled={saving}
                                        ariaLabel={interpolate(copy.creditPackAmountAria, {
                                          label,
                                        })}
                                        onChange={(next) =>
                                          updatePackAmount(packId, next, remaining)
                                        }
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className={modalStyles.creditPackRow}>
                                <div className={modalStyles.creditPackMeta}>
                                  <span className={modalStyles.creditPackLabel}>
                                    {copy.consumeCreditLegacy}
                                  </span>
                                </div>
                                <CreditAmountStepper
                                  value={creditAmounts.__legacy ?? 0}
                                  max={creditBalance}
                                  disabled={saving}
                                  ariaLabel={copy.consumeCreditLegacy}
                                  onChange={(next) =>
                                    onCreditAmountsChange?.({
                                      __legacy: clampCreditAmount(next, creditBalance),
                                    })
                                  }
                                />
                              </div>
                            )}

                            <div className={modalStyles.creditTotalRow}>
                              {interpolate(copy.creditTotalDebit, {
                                count: plannedDebitTotal,
                              })}
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <footer className={layout.footer}>
            <span className={layout.footerHint}>{copy.footerHint}</span>
            <div className={layout.footerActions}>
              <UiKitButton type="button" variant="secondary" onClick={onClose} disabled={saving}>
                {copy.cancel}
              </UiKitButton>
              <UiKitButton
                type="submit"
                variant="primary"
                disabled={!canSubmit}
                icon={saving ? undefined : "mdi:check-circle-outline"}
              >
                {saving ? (
                  <>
                    <Icon icon="mdi:loading" className={layout.spinning} aria-hidden />
                    {confirmLabel}
                  </>
                ) : (
                  confirmLabel
                )}
              </UiKitButton>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
