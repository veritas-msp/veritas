import { usePermissions } from "../../../contexts/PermissionsContext";
import AdminUsers from "./AdminUsers";
import AdminPermissions from "./AdminPermissions";

/**
 * Administration → Organisation → Profils & droits :
 * profils, accès aux pages et droits d'action réunis au même endroit.
 */
export default function AdminProfilesRights({ isCommunity = false }) {
  const { can, isAdmin } = usePermissions();
  const canManageProfiles = isAdmin || Boolean(can?.("admin_panel.users"));
  const canEditActions = isAdmin || Boolean(can?.("admin_panel.permissions"));

  // Sans le droit « Collaborateurs », seuls les droits d'action restent accessibles.
  if (!canManageProfiles) return <AdminPermissions />;

  return <AdminUsers isCommunity={isCommunity} section="rights" showActions={canEditActions} />;
}
