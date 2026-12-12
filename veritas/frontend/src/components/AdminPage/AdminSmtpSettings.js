import AdminPlatformShell from "./AdminPlatformShell";
import AdminGeneralSettingsSmtp from "./AdminGeneralSettingsSmtp";

/** Administration → Messagerie & notifications → Envoi des e-mails (SMTP). */
export default function AdminSmtpSettings() {
  return (
    <AdminPlatformShell>
      <AdminGeneralSettingsSmtp />
    </AdminPlatformShell>
  );
}
