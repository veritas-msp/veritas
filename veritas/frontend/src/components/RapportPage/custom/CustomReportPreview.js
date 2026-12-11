import { Fragment } from "react";
import { ReportPreviewBlock, reportValidationStyles as valStyles } from "../ReportValidationLayout";
import styles from "./CustomReportBuilder.module.css";
import { getTicketLinkLabel } from "../../TicketPage/ticketLinkUtils";

const BLOCK_TYPES = new Set([
  "operations",
  "materials",
  "checklist",
  "photos",
  "signature",
  "info",
]);

function formatDate(value, withTime = false) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return withTime
    ? date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
    : date.toLocaleDateString("fr-FR");
}

/** Valeur lisible d'un champ « simple » (une ligne libellé : valeur). */
export function formatSimpleValue(field, value, copy) {
  const empty = copy.common.empty;
  switch (field.type) {
    case "client":
      return value?.name || empty;
    case "contact":
      return value?.name ? [value.name, value.email].filter(Boolean).join(" · ") : empty;
    case "ticket":
      if (!value || (!value.id && !value.number)) return empty;
      return getTicketLinkLabel({
        id: value.id,
        ticket_number: value.number || value.id,
        title: value.title || "",
      });
    case "yesno":
      return value === true ? copy.common.yes : value === false ? copy.common.no : empty;
    case "multiselect":
      return Array.isArray(value) && value.length ? value.join(", ") : empty;
    case "rating": {
      const max = Number(field.config?.max) || 5;
      const n = Number(value) || 0;
      return n ? `${"★".repeat(n)}${"☆".repeat(Math.max(0, max - n))}  (${n}/${max})` : empty;
    }
    case "date":
      return formatDate(value) || empty;
    case "datetime":
      return formatDate(value, true) || empty;
    default:
      return String(value ?? "").trim() || empty;
  }
}

function statusLabel(status, ops) {
  if (status === "ok") return ops.statusOk;
  if (status === "pending") return ops.statusPending;
  if (status === "ko") return ops.statusKo;
  return "";
}

function BlockPreview({ field, value, copy }) {
  switch (field.type) {
    case "info":
      return field.config?.text ? (
        <div className={valStyles.previewBox}>
          <p className={valStyles.previewText}>{field.config.text}</p>
        </div>
      ) : null;
    case "operations": {
      const rows = (Array.isArray(value) ? value : []).filter((row) =>
        String(row.description || "").trim(),
      );
      return (
        <div className={valStyles.previewBox}>
          <span className={valStyles.fieldLabel}>{field.label}</span>
          {rows.length ? (
            <ul className={valStyles.previewTaskList}>
              {rows.map((row) => (
                <li key={row.id}>
                  <strong>{row.description}</strong>
                  {row.status ? ` · ${statusLabel(row.status, copy.operations)}` : ""}
                  {row.observations ? ` — ${row.observations}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className={valStyles.previewText}>{copy.operations.empty}</p>
          )}
        </div>
      );
    }
    case "materials": {
      const mat = copy.materials;
      const rows = (Array.isArray(value) ? value : []).filter(
        (row) => String(row.reference || "").trim() || String(row.serial || "").trim(),
      );
      return (
        <div className={valStyles.previewBox}>
          <span className={valStyles.fieldLabel}>{field.label}</span>
          {rows.length ? (
            <ul className={valStyles.previewTaskList}>
              {rows.map((row) => (
                <li key={row.id}>
                  {[
                    row.qte ? `${mat.qte} : ${row.qte}` : null,
                    row.reference || null,
                    row.serial ? `${mat.serial} : ${row.serial}` : null,
                    row.operation === "depot"
                      ? mat.depot
                      : row.operation === "recuperation"
                        ? mat.recuperation
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </li>
              ))}
            </ul>
          ) : (
            <p className={valStyles.previewText}>{mat.empty}</p>
          )}
        </div>
      );
    }
    case "checklist": {
      const rows = (Array.isArray(value) ? value : []).filter((row) =>
        String(row.label || "").trim(),
      );
      return (
        <div className={valStyles.previewBox}>
          <span className={valStyles.fieldLabel}>{field.label}</span>
          {rows.length ? (
            <ul className={styles.previewChecklist}>
              {rows.map((row) => (
                <li key={row.id} className={row.done ? styles.previewChecklistDone : ""}>
                  <span aria-hidden>{row.done ? "☑" : "☐"}</span> {row.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className={valStyles.previewText}>{copy.checklist.empty}</p>
          )}
        </div>
      );
    }
    case "photos": {
      const photos = Array.isArray(value) ? value : [];
      if (!photos.length) return null;
      return (
        <div className={styles.previewPhotoBlock}>
          <span className={valStyles.fieldLabel}>{field.label}</span>
          <div className={styles.previewPhotoGrid}>
            {photos.map((photo) => (
              <img
                key={photo.id}
                src={photo.dataUrl}
                alt={photo.name || field.label}
                className={valStyles.previewPhoto}
              />
            ))}
          </div>
        </div>
      );
    }
    default:
      return null;
  }
}

/**
 * Contenu du document : une section par étape du modèle. Les champs simples consécutifs
 * sont regroupés dans un encadré « libellé : valeur », les signatures côte à côte.
 */
export default function CustomReportPreview({ template, values, copy }) {
  return (
    <>
      {(template?.sections || []).map((section) => {
        const groups = [];
        section.fields.forEach((field) => {
          const kind =
            field.type === "signature"
              ? "signature"
              : BLOCK_TYPES.has(field.type)
                ? "block"
                : "simple";
          const last = groups[groups.length - 1];
          if (kind !== "block" && last?.kind === kind) last.fields.push(field);
          else groups.push({ kind, fields: [field] });
        });
        if (!groups.length) return null;
        return (
          <ReportPreviewBlock key={section.id} title={section.title}>
            {groups.map((group, index) => (
              <Fragment key={`${section.id}-${index}`}>
                {group.kind === "simple" ? (
                  <div className={`${valStyles.previewBox} ${styles.previewPairs}`.trim()}>
                    {group.fields.map((field) => (
                      <div
                        key={field.id}
                        className={field.type === "textarea" ? styles.previewPairWide : ""}
                      >
                        <strong>{field.label}</strong> :{" "}
                        <span className={styles.previewValue}>
                          {formatSimpleValue(field, values?.[field.id], copy)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {group.kind === "signature" ? (
                  <div className={valStyles.previewSignatureGrid}>
                    {group.fields.map((field) => {
                      const value = values?.[field.id] || {};
                      return (
                        <div key={field.id} className={valStyles.previewSignatureBox}>
                          <span className={valStyles.fieldLabel}>{field.label}</span>
                          {field.config?.signerLabel || value.name ? (
                            <span className={styles.previewSigner}>
                              {[field.config?.signerLabel, value.name].filter(Boolean).join(" · ")}
                            </span>
                          ) : null}
                          {value.image ? (
                            <img
                              src={value.image}
                              alt={field.label}
                              className={valStyles.previewSignatureImage}
                            />
                          ) : (
                            <div className={valStyles.previewSignatureEmpty}>—</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                {group.kind === "block" ? (
                  <BlockPreview
                    field={group.fields[0]}
                    value={values?.[group.fields[0].id]}
                    copy={copy}
                  />
                ) : null}
              </Fragment>
            ))}
          </ReportPreviewBlock>
        );
      })}
    </>
  );
}
