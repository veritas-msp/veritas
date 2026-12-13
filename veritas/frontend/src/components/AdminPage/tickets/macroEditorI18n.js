import { createLocaleGetter } from "../../../i18n/translate";

/** Libellés des éditeurs d'actions de macro (type d'action, commentaire). */
const MACRO_EDITOR_COPY = {
  fr: {
    actionType: "Type d'action",
    webhookRequired: "Intégration requise",
    freeForm: "Message libre (sans modèle)",
    internalNote: "Note interne (invisible pour le client)",
    commentPlaceholder: "Commentaire à ajouter",
  },
  en: {
    actionType: "Action type",
    webhookRequired: "Integration required",
    freeForm: "Free-form message (no template)",
    internalNote: "Internal note (not visible to the client)",
    commentPlaceholder: "Comment to add",
  },
  de: {
    actionType: "Aktionstyp",
    webhookRequired: "Integration erforderlich",
    freeForm: "Freie Nachricht (ohne Vorlage)",
    internalNote: "Interne Notiz (für den Kunden nicht sichtbar)",
    commentPlaceholder: "Hinzuzufügender Kommentar",
  },
  it: {
    actionType: "Tipo di azione",
    webhookRequired: "Integrazione richiesta",
    freeForm: "Messaggio libero (senza modello)",
    internalNote: "Nota interna (non visibile al cliente)",
    commentPlaceholder: "Commento da aggiungere",
  },
  es: {
    actionType: "Tipo de acción",
    webhookRequired: "Integración necesaria",
    freeForm: "Mensaje libre (sin plantilla)",
    internalNote: "Nota interna (no visible para el cliente)",
    commentPlaceholder: "Comentario que añadir",
  },
};

export const getMacroEditorCopy = createLocaleGetter(MACRO_EDITOR_COPY);
