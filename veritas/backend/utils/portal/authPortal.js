/**
 * Page de connexion utilisée (habillage) : "client" pour /portail, "agent" sinon.
 * Elle ne restreint plus l'accès : c'est le rôle du compte qui décide de la destination.
 */
export function normalizePortal(portal) {
  return portal === "client" ? "client" : "agent";
}
