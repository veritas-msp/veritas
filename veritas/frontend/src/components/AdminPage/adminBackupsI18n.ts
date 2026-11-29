export interface BackupsCopy {
  title: string;
  description: string;
  lastRun: string;
  never: string;
  neverHint: string;
  success: string;
  failed: string;
  scheduled: string;
  manual: string;
  planTitle: string;
  enabled: string;
  disabled: string;
  frequency: string;
  daily: string;
  custom: string;
  time: string;
  cron: string;
  cronHint: string;
  retention: string;
  retentionHint: string;
  days: string;
  savePlan: string;
  planSaved: string;
  backupNow: string;
  backingUp: string;
  backupDone: string;
  files: string;
  file: string;
  date: string;
  size: string;
  kind: string;
  auto: string;
  handmade: string;
  empty: string;
  download: string;
  restore: string;
  delete: string;
  restoreTitle: string;
  restoreMessage: string;
  restoreConfirm: string;
  restoreDone: string;
  deleteTitle: string;
  deleteMessage: string;
  deleted: string;
  offsiteHint: string;
}

const fr: BackupsCopy = {
  title: "Sauvegardes de la base de données",
  description:
    "Copie complète de la base (entreprises, tickets, réglages…) au format SQL, faite par le serveur.",
  lastRun: "Dernière sauvegarde",
  never: "Aucune sauvegarde n'a encore été faite.",
  neverHint: "Lancez une première sauvegarde pour vérifier que tout fonctionne.",
  success: "Réussie",
  failed: "Échec",
  scheduled: "planifiée",
  manual: "manuelle",
  planTitle: "Sauvegarde automatique",
  enabled: "Activée",
  disabled: "Désactivée",
  frequency: "Fréquence",
  daily: "Tous les jours",
  custom: "Personnalisée (cron)",
  time: "Heure",
  cron: "Expression cron",
  cronHint: "minute heure jour mois jour-de-semaine, à l'heure du serveur. Ex. : 0 2 * * 1-5",
  retention: "Conservation",
  retentionHint: "Les sauvegardes automatiques plus anciennes sont supprimées.",
  days: "j",
  savePlan: "Enregistrer",
  planSaved: "Plan de sauvegarde enregistré.",
  backupNow: "Sauvegarder maintenant",
  backingUp: "Sauvegarde en cours…",
  backupDone: "Sauvegarde terminée.",
  files: "Fichiers de sauvegarde",
  file: "Fichier",
  date: "Date",
  size: "Taille",
  kind: "Type",
  auto: "Automatique",
  handmade: "Manuelle",
  empty: "Aucun fichier de sauvegarde.",
  download: "Télécharger",
  restore: "Restaurer",
  delete: "Supprimer",
  restoreTitle: "Restaurer cette sauvegarde ?",
  restoreMessage:
    "La base actuelle sera remplacée par le contenu de « {file} ». Tout ce qui a été saisi depuis cette sauvegarde sera perdu, et les utilisateurs connectés devront peut-être se reconnecter. Faites d'abord une sauvegarde de l'état actuel si vous avez un doute.",
  restoreConfirm: "Restaurer",
  restoreDone: "Sauvegarde restaurée.",
  deleteTitle: "Supprimer cette sauvegarde ?",
  deleteMessage: "Le fichier « {file} » sera supprimé définitivement du serveur.",
  deleted: "Sauvegarde supprimée.",
  offsiteHint:
    "Les sauvegardes restent sur ce serveur : téléchargez-les régulièrement ou copiez le dossier vers un autre emplacement pour vous protéger d'une panne du serveur.",
};

const en: BackupsCopy = {
  title: "Database backups",
  description:
    "Full copy of the database (companies, tickets, settings…) as SQL, made by the server.",
  lastRun: "Last backup",
  never: "No backup has been made yet.",
  neverHint: "Run a first backup to check that everything works.",
  success: "Succeeded",
  failed: "Failed",
  scheduled: "scheduled",
  manual: "manual",
  planTitle: "Automatic backup",
  enabled: "On",
  disabled: "Off",
  frequency: "Frequency",
  daily: "Every day",
  custom: "Custom (cron)",
  time: "Time",
  cron: "Cron expression",
  cronHint: "minute hour day month weekday, server time. E.g. 0 2 * * 1-5",
  retention: "Keep for",
  retentionHint: "Older automatic backups are deleted.",
  days: "d",
  savePlan: "Save",
  planSaved: "Backup plan saved.",
  backupNow: "Back up now",
  backingUp: "Backing up…",
  backupDone: "Backup completed.",
  files: "Backup files",
  file: "File",
  date: "Date",
  size: "Size",
  kind: "Type",
  auto: "Automatic",
  handmade: "Manual",
  empty: "No backup file.",
  download: "Download",
  restore: "Restore",
  delete: "Delete",
  restoreTitle: "Restore this backup?",
  restoreMessage:
    "The current database will be replaced by the content of “{file}”. Everything entered since this backup will be lost, and signed-in users may have to sign in again. Back up the current state first if in doubt.",
  restoreConfirm: "Restore",
  restoreDone: "Backup restored.",
  deleteTitle: "Delete this backup?",
  deleteMessage: "The file “{file}” will be permanently deleted from the server.",
  deleted: "Backup deleted.",
  offsiteHint:
    "Backups stay on this server: download them regularly or copy the folder elsewhere to be protected from a server failure.",
};

const de: BackupsCopy = {
  ...en,
  title: "Datenbanksicherungen",
  description:
    "Vollständige Kopie der Datenbank (Unternehmen, Tickets, Einstellungen…) als SQL, vom Server erstellt.",
  lastRun: "Letzte Sicherung",
  never: "Es wurde noch keine Sicherung erstellt.",
  neverHint: "Starten Sie eine erste Sicherung, um zu prüfen, dass alles funktioniert.",
  success: "Erfolgreich",
  failed: "Fehlgeschlagen",
  scheduled: "geplant",
  manual: "manuell",
  planTitle: "Automatische Sicherung",
  enabled: "Aktiv",
  disabled: "Inaktiv",
  frequency: "Häufigkeit",
  daily: "Täglich",
  custom: "Benutzerdefiniert (cron)",
  time: "Uhrzeit",
  cron: "Cron-Ausdruck",
  cronHint: "Minute Stunde Tag Monat Wochentag, Serverzeit. Z. B. 0 2 * * 1-5",
  retention: "Aufbewahrung",
  retentionHint: "Ältere automatische Sicherungen werden gelöscht.",
  days: "T",
  savePlan: "Speichern",
  planSaved: "Sicherungsplan gespeichert.",
  backupNow: "Jetzt sichern",
  backingUp: "Sicherung läuft…",
  backupDone: "Sicherung abgeschlossen.",
  files: "Sicherungsdateien",
  file: "Datei",
  date: "Datum",
  size: "Größe",
  kind: "Art",
  auto: "Automatisch",
  handmade: "Manuell",
  empty: "Keine Sicherungsdatei.",
  download: "Herunterladen",
  restore: "Wiederherstellen",
  delete: "Löschen",
  restoreTitle: "Diese Sicherung wiederherstellen?",
  restoreMessage:
    "Die aktuelle Datenbank wird durch den Inhalt von „{file}“ ersetzt. Alles, was seit dieser Sicherung erfasst wurde, geht verloren. Sichern Sie im Zweifel zuerst den aktuellen Stand.",
  restoreConfirm: "Wiederherstellen",
  restoreDone: "Sicherung wiederhergestellt.",
  deleteTitle: "Diese Sicherung löschen?",
  deleteMessage: "Die Datei „{file}“ wird endgültig vom Server gelöscht.",
  deleted: "Sicherung gelöscht.",
  offsiteHint:
    "Die Sicherungen bleiben auf diesem Server: Laden Sie sie regelmäßig herunter oder kopieren Sie den Ordner an einen anderen Ort.",
};

const it: BackupsCopy = {
  ...en,
  title: "Backup del database",
  description:
    "Copia completa del database (aziende, ticket, impostazioni…) in formato SQL, eseguita dal server.",
  lastRun: "Ultimo backup",
  never: "Nessun backup è stato ancora eseguito.",
  neverHint: "Avvia un primo backup per verificare che tutto funzioni.",
  success: "Riuscito",
  failed: "Non riuscito",
  scheduled: "pianificato",
  manual: "manuale",
  planTitle: "Backup automatico",
  enabled: "Attivo",
  disabled: "Disattivato",
  frequency: "Frequenza",
  daily: "Ogni giorno",
  custom: "Personalizzata (cron)",
  time: "Ora",
  cron: "Espressione cron",
  cronHint: "minuto ora giorno mese giorno-settimana, ora del server. Es. 0 2 * * 1-5",
  retention: "Conservazione",
  retentionHint: "I backup automatici più vecchi vengono eliminati.",
  days: "g",
  savePlan: "Salva",
  planSaved: "Piano di backup salvato.",
  backupNow: "Esegui backup ora",
  backingUp: "Backup in corso…",
  backupDone: "Backup completato.",
  files: "File di backup",
  file: "File",
  date: "Data",
  size: "Dimensione",
  kind: "Tipo",
  auto: "Automatico",
  handmade: "Manuale",
  empty: "Nessun file di backup.",
  download: "Scarica",
  restore: "Ripristina",
  delete: "Elimina",
  restoreTitle: "Ripristinare questo backup?",
  restoreMessage:
    "Il database attuale sarà sostituito dal contenuto di «{file}». Tutto ciò che è stato inserito dopo questo backup andrà perso. In caso di dubbio, esegui prima un backup dello stato attuale.",
  restoreConfirm: "Ripristina",
  restoreDone: "Backup ripristinato.",
  deleteTitle: "Eliminare questo backup?",
  deleteMessage: "Il file «{file}» sarà eliminato definitivamente dal server.",
  deleted: "Backup eliminato.",
  offsiteHint:
    "I backup restano su questo server: scaricali regolarmente o copia la cartella in un altro luogo.",
};

const es: BackupsCopy = {
  ...en,
  title: "Copias de seguridad de la base de datos",
  description:
    "Copia completa de la base (empresas, tickets, ajustes…) en formato SQL, hecha por el servidor.",
  lastRun: "Última copia",
  never: "Todavía no se ha hecho ninguna copia.",
  neverHint: "Lance una primera copia para comprobar que todo funciona.",
  success: "Correcta",
  failed: "Error",
  scheduled: "programada",
  manual: "manual",
  planTitle: "Copia automática",
  enabled: "Activada",
  disabled: "Desactivada",
  frequency: "Frecuencia",
  daily: "Todos los días",
  custom: "Personalizada (cron)",
  time: "Hora",
  cron: "Expresión cron",
  cronHint: "minuto hora día mes día-semana, hora del servidor. Ej.: 0 2 * * 1-5",
  retention: "Conservación",
  retentionHint: "Las copias automáticas más antiguas se eliminan.",
  days: "d",
  savePlan: "Guardar",
  planSaved: "Plan de copias guardado.",
  backupNow: "Copiar ahora",
  backingUp: "Copia en curso…",
  backupDone: "Copia terminada.",
  files: "Archivos de copia",
  file: "Archivo",
  date: "Fecha",
  size: "Tamaño",
  kind: "Tipo",
  auto: "Automática",
  handmade: "Manual",
  empty: "Ningún archivo de copia.",
  download: "Descargar",
  restore: "Restaurar",
  delete: "Eliminar",
  restoreTitle: "¿Restaurar esta copia?",
  restoreMessage:
    "La base actual será reemplazada por el contenido de «{file}». Todo lo introducido desde esta copia se perderá. En caso de duda, haga antes una copia del estado actual.",
  restoreConfirm: "Restaurar",
  restoreDone: "Copia restaurada.",
  deleteTitle: "¿Eliminar esta copia?",
  deleteMessage: "El archivo «{file}» se eliminará definitivamente del servidor.",
  deleted: "Copia eliminada.",
  offsiteHint:
    "Las copias se quedan en este servidor: descárguelas con regularidad o copie la carpeta a otro lugar.",
};

const COPY: Record<string, BackupsCopy> = { fr, en, de, it, es };

export function getBackupsCopy(locale: string | null | undefined): BackupsCopy {
  return COPY[String(locale || "fr").slice(0, 2)] ?? fr;
}
