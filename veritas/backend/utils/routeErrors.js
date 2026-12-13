/**
 * Réponse d'erreur d'une route : une erreur prévue (err.status 4xx) garde son message, tout le
 * reste (SQL, panne réseau, bug) répond « Server error » sans rien révéler ; le détail reste
 * dans les journaux du serveur.
 */
export function sendRouteError(res, label, err) {
  const status = Number(err?.status ?? err?.statusCode);
  const expected = Number.isInteger(status) && status >= 400 && status < 500;
  if (!expected) console.error(`${label}:`, err?.message || err);
  if (res.headersSent) return;
  res
    .status(expected ? status : 500)
    .json(expected ? { error: err.message || "Request error" } : { error: "Server error" });
}
