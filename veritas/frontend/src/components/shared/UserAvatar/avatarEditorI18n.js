import { createLocaleGetter } from "../../../i18n/translate";
const AVATAR_EDITOR_COPY = {
  fr: {
    currentLabel: "Photo affichée dans le chat support",
    currentHint:
      "Cliquez sur la photo ou déposez une image (JPG, PNG, WebP · 2 Mo max.), ou choisissez un avatar.",
    upload: "Changer la photo",
    remove: "Retirer la photo",
    reset: "Réinitialiser",
    toast: {
      presetUpdated: "Avatar mis à jour",
      presetError: "Impossible d'enregistrer l'avatar",
      invalidFormat: "Formats acceptés : JPG, PNG, WebP",
      tooLarge: "Image trop volumineuse (max. 2 Mo)",
      photoSaved: "Photo de profil enregistrée",
      uploadError: "Impossible d'envoyer l'image",
      cleared: "Avatar réinitialisé",
      clearError: "Impossible de réinitialiser l'avatar",
    },
  },
  en: {
    currentLabel: "Photo shown in support chat",
    currentHint:
      "Click the photo or drop an image (JPG, PNG, WebP · max. 2 MB), or pick an avatar.",
    upload: "Change photo",
    remove: "Remove photo",
    reset: "Reset",
    toast: {
      presetUpdated: "Avatar updated",
      presetError: "Unable to save avatar",
      invalidFormat: "Accepted formats: JPG, PNG, WebP",
      tooLarge: "Image too large (max. 2 MB)",
      photoSaved: "Profile photo saved",
      uploadError: "Unable to upload image",
      cleared: "Avatar reset",
      clearError: "Unable to reset avatar",
    },
  },
  de: {
    currentLabel: "Foto im Support-Chat angezeigt",
    currentHint:
      "Klicken Sie auf das Foto oder ziehen Sie ein Bild hierher (JPG, PNG, WebP · max. 2 MB) oder wählen Sie einen Avatar.",
    upload: "Foto ändern",
    remove: "Foto entfernen",
    reset: "Zurücksetzen",
    toast: {
      presetUpdated: "Avatar aktualisiert",
      presetError: "Avatar konnte nicht gespeichert werden",
      invalidFormat: "Akzeptierte Formate: JPG, PNG, WebP",
      tooLarge: "Bild zu groß (max. 2 MB)",
      photoSaved: "Profilfoto gespeichert",
      uploadError: "Bild konnte nicht hochgeladen werden",
      cleared: "Avatar zurückgesetzt",
      clearError: "Avatar konnte nicht zurückgesetzt werden",
    },
  },
  it: {
    currentLabel: "Foto mostrata nella chat di supporto",
    currentHint:
      "Clicca sulla foto o trascina un'immagine (JPG, PNG, WebP · max. 2 MB), oppure scegli un avatar.",
    upload: "Cambia foto",
    remove: "Rimuovi foto",
    reset: "Reimposta",
    toast: {
      presetUpdated: "Avatar aggiornato",
      presetError: "Impossibile salvare l'avatar",
      invalidFormat: "Formati accettati: JPG, PNG, WebP",
      tooLarge: "Immagine troppo grande (max. 2 MB)",
      photoSaved: "Foto del profilo salvata",
      uploadError: "Impossibile caricare l'immagine",
      cleared: "Avatar reimpostato",
      clearError: "Impossibile reimpostare l'avatar",
    },
  },
  es: {
    currentLabel: "Foto mostrada en el chat de soporte",
    currentHint:
      "Haga clic en la foto o suelte una imagen (JPG, PNG, WebP · máx. 2 MB), o elija un avatar.",
    upload: "Cambiar foto",
    remove: "Quitar foto",
    reset: "Restablecer",
    toast: {
      presetUpdated: "Avatar actualizado",
      presetError: "No se pudo guardar el avatar",
      invalidFormat: "Formatos aceptados: JPG, PNG, WebP",
      tooLarge: "Imagen demasiado grande (máx. 2 MB)",
      photoSaved: "Foto de perfil guardada",
      uploadError: "No se pudo subir la imagen",
      cleared: "Avatar restablecido",
      clearError: "No se pudo restablecer el avatar",
    },
  },
};
export const getAvatarEditorCopy = createLocaleGetter(AVATAR_EDITOR_COPY);
