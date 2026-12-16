/**
 * Décompte / remboursement de crédits sur plusieurs tâches d'un ticket prestation.
 * Chaque tâche garde sa propre source (`task:<id>`) : on peut ensuite la rembourser seule.
 */
import { getUsableSupportCreditPacks } from "../../components/TicketPage/ticketClientSummaryUtils";
import { getTaskCreditBalance } from "../../components/TicketPage/sales/SalesCreditDebitFields";

export const BULK_CREDIT_PACK_AUTO = "auto";

/**
 * Prépare `perTask` crédits sur chaque tâche, pris dans un pack choisi ou, en automatique,
 * dans les packs utilisables dans l'ordre (sans pack : sur le solde de l'entreprise).
 * Rien n'est réparti partiellement sur une tâche : une tâche est servie en entier ou pas.
 *
 * @returns {{ plan: { taskId: string, debits: { packId: string|null, amount: number }[] }[],
 *   requested: number, total: number, available: number, missing: number }}
 *   missing : crédits qui manquent au solde (pack choisi ou tous les packs) pour tout servir.
 */
export function planBulkCreditDebits(
  taskIds,
  perTask,
  { packs = [], balance = 0, packId = BULK_CREDIT_PACK_AUTO } = {},
) {
  const ids = (Array.isArray(taskIds) ? taskIds : []).map(String).filter(Boolean);
  const amount = Math.max(0, Math.floor(Number(perTask) || 0));
  const requested = ids.length * amount;
  if (amount <= 0 || ids.length === 0) {
    return { plan: [], requested: 0, total: 0, available: 0, missing: 0 };
  }

  const usable = getUsableSupportCreditPacks(packs).map((pack) => ({
    id: String(pack.id),
    remaining: Math.max(0, Math.floor(Number(pack.remaining_amount) || 0)),
  }));
  const sources =
    usable.length > 0
      ? packId && packId !== BULK_CREDIT_PACK_AUTO
        ? usable.filter((pack) => pack.id === String(packId))
        : usable
      : [{ id: null, remaining: Math.max(0, Math.floor(Number(balance) || 0)) }];

  const available = sources.reduce((sum, source) => sum + source.remaining, 0);
  const plan = [];
  let total = 0;
  for (const taskId of ids) {
    const left = sources.reduce((sum, source) => sum + source.remaining, 0);
    if (left < amount) break;
    let due = amount;
    const debits = [];
    for (const source of sources) {
      if (due <= 0) break;
      const take = Math.min(due, source.remaining);
      if (take <= 0) continue;
      source.remaining -= take;
      due -= take;
      debits.push({ packId: source.id, amount: take });
    }
    plan.push({ taskId, debits });
    total += amount;
  }
  return { plan, requested, total, available, missing: Math.max(0, requested - available) };
}

/** Tâches de la sélection qui portent des crédits, avec leur total. */
export function planBulkCreditRefunds(taskIds, sourceBalances) {
  const plan = (Array.isArray(taskIds) ? taskIds : [])
    .map(String)
    .filter(Boolean)
    .map((taskId) => ({
      taskId,
      total: Number(getTaskCreditBalance(sourceBalances, taskId)?.total) || 0,
    }))
    .filter((row) => row.total > 0);
  return { plan, total: plan.reduce((sum, row) => sum + row.total, 0) };
}
