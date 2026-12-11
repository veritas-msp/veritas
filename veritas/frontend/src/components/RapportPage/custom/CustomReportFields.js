import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import SignatureCanvas from "react-signature-canvas";
import { toast } from "react-toastify";
import useMediaQuery from "../../../hooks/useMediaQuery";
import { interpolate } from "../../../i18n/translate";
import { getModalDropdownZIndex } from "../../../utils/dropdownPortal";
import { getTicketLinkLabel, getTicketLinkSearchText } from "../../TicketPage/ticketLinkUtils";
import formStyles from "../reportBuilderForm.module.css";
import styles from "./CustomReportBuilder.module.css";
import {
  createChecklistRow,
  createMaterialRow,
  createOperationRow,
  listModeOf,
  makeId,
} from "./customReportModel";

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
// Photos réduites avant stockage : un cliché de 15 Mo pèse quelques centaines de Ko.
const PHOTO_MAX_EDGE = 2200;
const PHOTO_JPEG_QUALITY = 0.86;
const TICKET_DROPDOWN_MAX_HEIGHT = 240;
const TICKET_SUGGESTION_LIMIT = 40;

function downscalePhotoDataUrl(dataUrl) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const ratio = Math.min(
          1,
          PHOTO_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight),
        );
        const width = Math.max(1, Math.round(image.naturalWidth * ratio));
        const height = Math.max(1, Math.round(image.naturalHeight * ratio));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
        const reduced = canvas.toDataURL("image/jpeg", PHOTO_JPEG_QUALITY);
        resolve(reduced.length < dataUrl.length ? reduced : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}

export function FieldShell({ field, children, block = false }) {
  const full = field.width !== "half" || block;
  return (
    <div className={`${formStyles.field} ${full ? formStyles.formGridFull : ""}`.trim()}>
      <span className={formStyles.fieldLabel}>
        {field.label}
        {field.required ? (
          <span className={formStyles.requiredMark} aria-hidden>
            *
          </span>
        ) : null}
      </span>
      {children}
      {field.help ? <span className={formStyles.fieldHint}>{field.help}</span> : null}
    </div>
  );
}

function OperationsInput({ field, value, onChange, copy }) {
  const mode = listModeOf(field);
  const rows = Array.isArray(value) ? value : [];
  const ops = copy.operations;
  const update = (index, patch) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const statuses = [
    { value: "ok", icon: "mdi:check-bold", label: ops.statusOk, active: styles.statusBtnActiveOk },
    {
      value: "pending",
      icon: "mdi:clock-outline",
      label: ops.statusPending,
      active: styles.statusBtnActivePending,
    },
    { value: "ko", icon: "mdi:close-thick", label: ops.statusKo, active: styles.statusBtnActivePb },
  ];
  return (
    <div className={styles.blockPanel}>
      <div className={styles.tableScroll}>
        <div className={styles.operationsTable} role="table">
          <div className={styles.operationsHead} role="row">
            <span className={styles.operationsHeadLabel} role="columnheader">
              {ops.description}
            </span>
            <span className={styles.operationsHeadLabel} role="columnheader">
              {ops.observations}
            </span>
            <span
              className={`${styles.operationsHeadStatus} ${styles.operationsHeadStatusWide}`}
              role="columnheader"
            >
              {ops.status}
            </span>
            <span className={styles.operationsHeadStatus} role="columnheader" aria-hidden>
              {" "}
            </span>
          </div>
          {rows.length === 0 ? (
            <p className={styles.tableEmpty}>{ops.empty}</p>
          ) : (
            rows.map((row, index) => (
              <div key={row.id || index} className={styles.operationsRow} role="row">
                {row.preset ? (
                  <span className={styles.presetLabel} title={row.description}>
                    <Icon icon="mdi:lock-outline" aria-hidden />
                    {row.description}
                  </span>
                ) : (
                  <input
                    className={styles.movementCellInput}
                    value={row.description || ""}
                    onChange={(e) => update(index, { description: e.target.value })}
                    placeholder={ops.descriptionPlaceholder}
                    aria-label={`${ops.description} ${index + 1}`}
                  />
                )}
                <input
                  className={styles.movementCellInput}
                  value={row.observations || ""}
                  onChange={(e) => update(index, { observations: e.target.value })}
                  placeholder={ops.observationsPlaceholder}
                  aria-label={`${ops.observations} ${index + 1}`}
                />
                {statuses.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`${styles.statusBtn} ${row.status === option.value ? option.active : ""}`.trim()}
                    aria-pressed={row.status === option.value}
                    title={option.label}
                    onClick={() =>
                      update(index, { status: row.status === option.value ? "" : option.value })
                    }
                  >
                    <Icon icon={option.icon} aria-hidden />
                    <span className={styles.statusBtnLabel}>{option.label}</span>
                  </button>
                ))}
                {row.preset ? (
                  <span aria-hidden />
                ) : (
                  <button
                    type="button"
                    className={styles.movementRowRemove}
                    onClick={() => onChange(rows.filter((_, i) => i !== index))}
                    aria-label={copy.common.remove}
                  >
                    <Icon icon="mdi:close" aria-hidden />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
      {mode !== "fixed" ? (
        <button
          type="button"
          className={formStyles.addBtn}
          onClick={() => onChange([...rows, createOperationRow()])}
        >
          <Icon icon="mdi:plus" aria-hidden />
          {ops.add}
        </button>
      ) : null}
    </div>
  );
}

function MaterialsInput({ value, onChange, copy }) {
  const rows = Array.isArray(value) ? value : [];
  const mat = copy.materials;
  const update = (index, patch) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className={styles.blockPanel}>
      <div className={styles.tableScroll}>
        <div className={`${styles.movementTable} ${styles.materialTable}`} role="table">
          <div className={styles.materialTableHead} role="row">
            <span role="columnheader">{mat.qte}</span>
            <span role="columnheader">{mat.reference}</span>
            <span role="columnheader">{mat.serial}</span>
            <span role="columnheader">{mat.depot}</span>
            <span role="columnheader">{mat.recuperation}</span>
            <span role="columnheader" aria-hidden>
              {" "}
            </span>
          </div>
          {rows.length === 0 ? (
            <p className={styles.tableEmpty}>{mat.empty}</p>
          ) : (
            rows.map((row, index) => (
              <div key={row.id || index} className={styles.materialRow} role="row">
                <input
                  className={styles.movementCellInput}
                  inputMode="numeric"
                  value={row.qte || ""}
                  onChange={(e) => update(index, { qte: e.target.value })}
                  placeholder={mat.qte}
                  aria-label={`${mat.qte} ${index + 1}`}
                />
                <input
                  className={styles.movementCellInput}
                  value={row.reference || ""}
                  onChange={(e) => update(index, { reference: e.target.value })}
                  placeholder={mat.reference}
                  aria-label={`${mat.reference} ${index + 1}`}
                />
                <input
                  className={styles.movementCellInput}
                  value={row.serial || ""}
                  onChange={(e) => update(index, { serial: e.target.value })}
                  placeholder={mat.serial}
                  aria-label={`${mat.serial} ${index + 1}`}
                />
                {[
                  ["depot", styles.statusBtnActiveOk, mat.depot],
                  ["recuperation", styles.statusBtnActivePb, mat.recuperation],
                ].map(([operation, activeClass, label]) => (
                  <button
                    key={operation}
                    type="button"
                    className={`${styles.statusBtn} ${row.operation === operation ? activeClass : ""}`.trim()}
                    aria-pressed={row.operation === operation}
                    onClick={() =>
                      update(index, { operation: row.operation === operation ? "" : operation })
                    }
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  className={styles.movementRowRemove}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                  aria-label={copy.common.remove}
                >
                  <Icon icon="mdi:close" aria-hidden />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
      <button
        type="button"
        className={formStyles.addBtn}
        onClick={() => onChange([...rows, createMaterialRow()])}
      >
        <Icon icon="mdi:plus" aria-hidden />
        {mat.add}
      </button>
    </div>
  );
}

function ChecklistInput({ field, value, onChange, copy }) {
  const mode = listModeOf(field);
  const rows = Array.isArray(value) ? value : [];
  const chk = copy.checklist;
  const update = (index, patch) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className={styles.blockPanel}>
      {rows.length === 0 ? <p className={styles.tableEmpty}>{chk.empty}</p> : null}
      <ul className={styles.checklist}>
        {rows.map((row, index) => (
          <li
            key={row.id || index}
            className={`${styles.checklistRow} ${row.done ? styles.checklistRowDone : ""}`.trim()}
          >
            <button
              type="button"
              className={styles.checklistBox}
              aria-pressed={Boolean(row.done)}
              onClick={() => update(index, { done: !row.done })}
            >
              <Icon icon={row.done ? "mdi:check-bold" : "mdi:checkbox-blank-outline"} aria-hidden />
            </button>
            {row.preset ? (
              <span className={styles.presetLabel}>{row.label}</span>
            ) : (
              <input
                className={styles.movementCellInput}
                value={row.label || ""}
                placeholder={chk.placeholder}
                onChange={(e) => update(index, { label: e.target.value })}
              />
            )}
            {row.preset ? (
              <span aria-hidden />
            ) : (
              <button
                type="button"
                className={styles.movementRowRemove}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
                aria-label={copy.common.remove}
              >
                <Icon icon="mdi:close" aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
      {mode !== "fixed" ? (
        <button
          type="button"
          className={formStyles.addBtn}
          onClick={() => onChange([...rows, createChecklistRow()])}
        >
          <Icon icon="mdi:plus" aria-hidden />
          {chk.add}
        </button>
      ) : null}
    </div>
  );
}

function PhotosInput({ field, value, onChange, copy }) {
  const photos = Array.isArray(value) ? value : [];
  const max = Number(field.config?.maxPhotos) || 8;
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const canUseCamera = useMediaQuery("(any-pointer: coarse)");
  const p = copy.photos;

  const handleSelect = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    const remaining = max - photos.length;
    if (remaining <= 0) {
      toast.error(p.limit);
      return;
    }
    if (files.length > remaining) toast.error(p.limit);
    const readers = files.slice(0, remaining).map(
      (file) =>
        new Promise((resolve) => {
          if (!String(file.type || "").startsWith("image/")) {
            toast.error(p.invalid);
            resolve(null);
            return;
          }
          if (file.size > MAX_PHOTO_BYTES) {
            toast.error(p.tooLarge);
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () =>
            downscalePhotoDataUrl(String(reader.result || "")).then((dataUrl) =>
              resolve({ id: makeId("photo"), dataUrl, name: file.name || "" }),
            );
          reader.onerror = () => {
            toast.error(p.invalid);
            resolve(null);
          };
          reader.readAsDataURL(file);
        }),
    );
    Promise.all(readers).then((items) => {
      const valid = items.filter(Boolean);
      if (valid.length) onChange([...photos, ...valid].slice(0, max));
    });
  };

  return (
    <div className={styles.blockPanel}>
      <div className={styles.photoButtons}>
        {canUseCamera ? (
          <button
            type="button"
            className={`${formStyles.addBtn} ${styles.cameraBtn}`.trim()}
            onClick={() => cameraRef.current?.click()}
            disabled={photos.length >= max}
          >
            <Icon icon="mdi:camera-outline" aria-hidden />
            {p.take}
          </button>
        ) : null}
        <button
          type="button"
          className={formStyles.addBtn}
          onClick={() => fileRef.current?.click()}
          disabled={photos.length >= max}
        >
          <Icon
            icon={canUseCamera ? "mdi:image-multiple-outline" : "mdi:camera-outline"}
            aria-hidden
          />
          {p.add}
        </button>
        <span className={formStyles.sectionHint}>
          {photos.length ? `${interpolate(p.count, { count: photos.length })} / ${max}` : p.empty}
        </span>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className={formStyles.srOnly}
        onChange={handleSelect}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className={formStyles.srOnly}
        onChange={handleSelect}
        tabIndex={-1}
        aria-hidden
      />
      {photos.length ? (
        <div className={styles.photoGrid}>
          {photos.map((photo) => (
            <div key={photo.id} className={styles.photoTile}>
              <img src={photo.dataUrl} alt={photo.name || field.label} />
              <button
                type="button"
                className={styles.photoRemove}
                onClick={() => onChange(photos.filter((item) => item.id !== photo.id))}
                aria-label={copy.common.remove}
              >
                <Icon icon="mdi:close" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SignatureInput({ field, value, onChange, copy }) {
  const padRef = useRef(null);
  const current = value && typeof value === "object" ? value : { image: "", name: "" };
  const currentRef = useRef(current);
  currentRef.current = current;
  const config = field.config || {};

  // Le canevas se vide au redimensionnement (rotation, clavier virtuel) ou au retour sur
  // l'étape : on redessine la signature enregistrée sans la déformer.
  useEffect(() => {
    const restore = () => {
      const pad = padRef.current;
      const dataUrl = currentRef.current?.image;
      if (!pad || !dataUrl || !pad.isEmpty?.()) return;
      const canvas = pad.getCanvas?.();
      if (!canvas) return;
      const image = new Image();
      image.onload = () => {
        const ratio = Math.max(window.devicePixelRatio || 1, 1);
        const naturalW = image.naturalWidth / ratio;
        const naturalH = image.naturalHeight / ratio;
        if (!naturalW || !naturalH || !pad.isEmpty?.()) return;
        const scale = Math.min(1, canvas.offsetWidth / naturalW, canvas.offsetHeight / naturalH);
        pad.fromDataURL(dataUrl, { width: naturalW * scale, height: naturalH * scale });
      };
      image.src = dataUrl;
    };
    restore();
    window.addEventListener("resize", restore);
    return () => window.removeEventListener("resize", restore);
  }, []);

  const capture = () => {
    const pad = padRef.current;
    if (!pad || pad.isEmpty?.()) return;
    onChange({ ...currentRef.current, image: pad.toDataURL("image/png") });
  };

  return (
    <div className={styles.signaturePad}>
      {config.signerLabel ? (
        <span className={styles.signatureSub}>{config.signerLabel}</span>
      ) : null}
      <SignatureCanvas
        ref={padRef}
        penColor="currentColor"
        canvasProps={{ className: styles.signatureCanvas }}
        onEnd={capture}
      />
      <div className={styles.signatureFoot}>
        {config.showName !== false ? (
          <input
            className={formStyles.fieldInput}
            value={current.name || ""}
            placeholder={copy.signature.namePlaceholder}
            onChange={(e) => onChange({ ...currentRef.current, name: e.target.value })}
          />
        ) : null}
        <button
          type="button"
          className={formStyles.linkBtn}
          onClick={() => {
            padRef.current?.clear();
            onChange({ ...currentRef.current, image: "" });
          }}
        >
          {copy.signature.clear}
        </button>
      </div>
    </div>
  );
}

function TicketInput({ value, onChange, tickets, loading, hasClient, copy }) {
  const current = value && typeof value === "object" ? value : { id: null, number: "" };
  const tk = copy.ticket;
  const linked = useMemo(() => {
    if (current.id == null || current.id === "") return null;
    return (
      tickets.find((t) => String(t.id) === String(current.id)) || {
        id: current.id,
        ticket_number: current.number || current.id,
        title: current.title || "",
      }
    );
  }, [current.id, current.number, current.title, tickets]);
  const [search, setSearch] = useState(() => (linked ? getTicketLinkLabel(linked) : ""));
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const anchorRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (linked) setSearch(getTicketLinkLabel(linked));
  }, [linked]);

  const filtered = useMemo(() => {
    const isLinkedLabel = linked && search.trim() === getTicketLinkLabel(linked).trim();
    const q = isLinkedLabel ? "" : search.trim().toLowerCase();
    const base = q ? tickets.filter((t) => getTicketLinkSearchText(t).includes(q)) : tickets;
    return base.slice(0, TICKET_SUGGESTION_LIMIT);
  }, [tickets, linked, search]);

  const position = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const up = below < 140 && above > below;
    setMenuStyle({
      position: "fixed",
      left: rect.left,
      width: rect.width,
      zIndex: getModalDropdownZIndex(),
      maxHeight: Math.max(120, Math.min(TICKET_DROPDOWN_MAX_HEIGHT, up ? above : below)),
      ...(up ? { top: rect.top - 4, transform: "translateY(-100%)" } : { top: rect.bottom - 1 }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    position();
  }, [open, position, filtered.length]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (wrapRef.current?.contains(event.target) || menuRef.current?.contains(event.target))
        return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, position]);

  const pick = (ticket) => {
    if (!ticket) return;
    setSearch(getTicketLinkLabel(ticket));
    setOpen(false);
    onChange({
      ...current,
      id: ticket.id,
      number: String(ticket.ticket_number || ticket.ticketNumber || ticket.id || ""),
      title: ticket.title || ticket.subject || "",
    });
  };

  const onKeyDown = (event) => {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open || !filtered.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => Math.min(h + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(filtered[highlight]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  if (!hasClient) return <p className={formStyles.fieldHint}>{tk.noClient}</p>;

  return (
    <div className={formStyles.ticketPickWrap} ref={wrapRef}>
      <div
        ref={anchorRef}
        className={`${formStyles.ticketSearchWrap} ${open ? formStyles.ticketSearchWrapOpen : ""}`.trim()}
      >
        <Icon icon="mdi:magnify" className={formStyles.ticketSearchIcon} aria-hidden />
        <input
          className={formStyles.ticketSearchInput}
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
            setHighlight(0);
            onChange({ ...current, id: null, number: e.target.value.trim(), title: "" });
          }}
          onFocus={() => !loading && setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={loading ? tk.loading : tk.placeholder}
          disabled={loading}
          autoComplete="off"
          aria-expanded={open}
          aria-haspopup="listbox"
        />
        {search ? (
          <button
            type="button"
            className={formStyles.ticketSearchClear}
            onClick={() => {
              setSearch("");
              setOpen(false);
              onChange({ ...current, id: null, number: "", title: "" });
            }}
            aria-label={tk.clear}
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        ) : null}
      </div>
      {open && menuStyle && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              className={formStyles.ticketDropdown}
              style={menuStyle}
              role="listbox"
            >
              {filtered.length === 0 ? (
                <div className={formStyles.ticketDropdownEmpty}>
                  {loading ? tk.loading : !tickets.length ? tk.empty : tk.noMatch}
                </div>
              ) : (
                filtered.map((ticket, idx) => (
                  <button
                    key={ticket.id}
                    type="button"
                    role="option"
                    aria-selected={String(current.id) === String(ticket.id)}
                    className={`${formStyles.ticketOption} ${idx === highlight ? formStyles.ticketOptionActive : ""} ${
                      String(current.id) === String(ticket.id)
                        ? formStyles.ticketOptionSelected
                        : ""
                    }`.trim()}
                    onMouseEnter={() => setHighlight(idx)}
                    onClick={() => pick(ticket)}
                  >
                    <span className={formStyles.ticketOptionLabel}>
                      {getTicketLinkLabel(ticket)}
                    </span>
                    {ticket.status ? (
                      <span className={formStyles.ticketOptionMeta}>{ticket.status}</span>
                    ) : null}
                  </button>
                ))
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function RatingInput({ field, value, onChange }) {
  const max = Number(field.config?.max) || 5;
  const current = Number(value) || 0;
  return (
    <div className={styles.ratingRow} role="radiogroup" aria-label={field.label}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={current === n}
          className={`${styles.ratingStar} ${n <= current ? styles.ratingStarOn : ""}`.trim()}
          onClick={() => onChange(current === n ? 0 : n)}
          aria-label={`${n} / ${max}`}
        >
          <Icon icon={n <= current ? "mdi:star" : "mdi:star-outline"} aria-hidden />
        </button>
      ))}
      <span className={styles.ratingValue}>{current ? `${current} / ${max}` : ""}</span>
    </div>
  );
}

function ToggleGroup({ options, value, onChange, multiple = false }) {
  const selected = multiple ? (Array.isArray(value) ? value : []) : value;
  return (
    <div className={styles.choiceButtons}>
      {options.map((option) => {
        const active = multiple ? selected.includes(option.value) : selected === option.value;
        return (
          <button
            key={String(option.value)}
            type="button"
            className={`${styles.contractToggleBtn} ${active ? styles.contractToggleBtnActive : ""}`.trim()}
            aria-pressed={active}
            onClick={() => {
              if (multiple) {
                onChange(
                  active ? selected.filter((v) => v !== option.value) : [...selected, option.value],
                );
              } else {
                onChange(active ? null : option.value);
              }
            }}
          >
            {multiple ? <Icon icon={active ? "mdi:check" : "mdi:plus"} aria-hidden /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Champ de saisie d'un rapport personnalisé, selon son type. */
export function CustomReportField({ field, value, onChange, copy, context }) {
  const {
    sites = [],
    contacts = [],
    contactsLoading = false,
    tickets = [],
    ticketsLoading = false,
  } = context || {};
  const hasClient = Boolean(context?.clientId);
  const inputProps = {
    className: formStyles.fieldInput,
    value: value ?? "",
    placeholder: field.placeholder || "",
    onChange: (e) => onChange(e.target.value),
  };

  switch (field.type) {
    case "info":
      return (
        <div className={`${formStyles.softPanel} ${formStyles.formGridFull}`.trim()}>
          {field.label ? <strong className={styles.infoTitle}>{field.label}</strong> : null}
          <p className={formStyles.softPanelHint}>{field.config?.text || ""}</p>
        </div>
      );
    case "client":
      return (
        <FieldShell field={field}>
          <div className={styles.readonlyChip}>
            <Icon icon="mdi:domain" aria-hidden />
            <span>{value?.name || copy.common.empty}</span>
          </div>
        </FieldShell>
      );
    case "site":
      return (
        <FieldShell field={field}>
          <select
            className={formStyles.fieldSelect}
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            disabled={!hasClient}
          >
            <option value="">{copy.site.placeholder}</option>
            {sites.map((site) => (
              <option key={site.key} value={site.label}>
                {site.label}
              </option>
            ))}
            {value && !sites.some((site) => site.label === value) ? (
              <option value={value}>{value}</option>
            ) : null}
          </select>
        </FieldShell>
      );
    case "contact":
      return (
        <FieldShell field={field}>
          <select
            className={formStyles.fieldSelect}
            value={value?.id != null ? String(value.id) : ""}
            onChange={(e) => {
              const picked = contacts.find((c) => String(c.id) === e.target.value);
              onChange(picked ? { ...picked } : { id: null, name: "", email: "" });
            }}
            disabled={!hasClient || contactsLoading}
          >
            <option value="">
              {contactsLoading ? copy.contact.loading : copy.contact.placeholder}
            </option>
            {contacts.map((contact) => (
              <option key={contact.id} value={String(contact.id)}>
                {contact.email ? `${contact.name} · ${contact.email}` : contact.name}
              </option>
            ))}
          </select>
        </FieldShell>
      );
    case "ticket":
      return (
        <FieldShell field={field}>
          <TicketInput
            value={value}
            onChange={onChange}
            tickets={tickets}
            loading={ticketsLoading}
            hasClient={hasClient}
            copy={copy}
          />
        </FieldShell>
      );
    case "textarea":
      return (
        <FieldShell field={field}>
          <textarea
            className={`${formStyles.fieldTextarea} ${styles.customTextarea}`.trim()}
            {...inputProps}
          />
        </FieldShell>
      );
    case "number":
      return (
        <FieldShell field={field}>
          <input type="number" inputMode="decimal" {...inputProps} />
        </FieldShell>
      );
    case "date":
    case "time":
    case "email":
      return (
        <FieldShell field={field}>
          <input type={field.type} {...inputProps} />
        </FieldShell>
      );
    case "datetime":
      return (
        <FieldShell field={field}>
          <input type="datetime-local" {...inputProps} />
        </FieldShell>
      );
    case "phone":
      return (
        <FieldShell field={field}>
          <input type="tel" inputMode="tel" {...inputProps} />
        </FieldShell>
      );
    case "select":
      return (
        <FieldShell field={field}>
          <select
            className={formStyles.fieldSelect}
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">{field.placeholder || copy.common.choose}</option>
            {field.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </FieldShell>
      );
    case "radio":
      return (
        <FieldShell field={field}>
          <ToggleGroup
            options={field.options.map((option) => ({ value: option, label: option }))}
            value={value || null}
            onChange={(next) => onChange(next || "")}
          />
        </FieldShell>
      );
    case "multiselect":
      return (
        <FieldShell field={field}>
          <ToggleGroup
            multiple
            options={field.options.map((option) => ({ value: option, label: option }))}
            value={value}
            onChange={onChange}
          />
        </FieldShell>
      );
    case "yesno":
      return (
        <FieldShell field={field}>
          <ToggleGroup
            options={[
              { value: true, label: copy.common.yes },
              { value: false, label: copy.common.no },
            ]}
            value={value}
            onChange={onChange}
          />
        </FieldShell>
      );
    case "rating":
      return (
        <FieldShell field={field}>
          <RatingInput field={field} value={value} onChange={onChange} />
        </FieldShell>
      );
    case "operations":
      return (
        <FieldShell field={field} block>
          <OperationsInput field={field} value={value} onChange={onChange} copy={copy} />
        </FieldShell>
      );
    case "materials":
      return (
        <FieldShell field={field} block>
          <MaterialsInput value={value} onChange={onChange} copy={copy} />
        </FieldShell>
      );
    case "checklist":
      return (
        <FieldShell field={field} block>
          <ChecklistInput field={field} value={value} onChange={onChange} copy={copy} />
        </FieldShell>
      );
    case "photos":
      return (
        <FieldShell field={field} block>
          <PhotosInput field={field} value={value} onChange={onChange} copy={copy} />
        </FieldShell>
      );
    case "signature":
      return (
        <FieldShell field={field}>
          <SignatureInput field={field} value={value} onChange={onChange} copy={copy} />
        </FieldShell>
      );
    case "technician":
    case "text":
    default:
      return (
        <FieldShell field={field}>
          <input type="text" {...inputProps} />
        </FieldShell>
      );
  }
}
