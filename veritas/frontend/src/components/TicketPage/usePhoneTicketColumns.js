import { useCallback, useMemo } from "react";
import { useBreakpoint } from "../../hooks/useBreakpoint";

const PHONE_COLUMN_WIDTHS = Object.freeze({ ticket_number: 58, status: 104 });
const PHONE_COLUMNS = new Set(["ticket_number", "title", "status"]);

/**
 * Sur téléphone, les listes de tickets ne gardent que ID, Sujet et Statut, sans case
 * de sélection : le reste se lit dans la fiche. L'export CSV garde toutes les colonnes.
 */
export default function usePhoneTicketColumns(tableColumns, getColumnStyle) {
  const { isPhone } = useBreakpoint();

  const displayColumns = useMemo(() => {
    if (!isPhone) return tableColumns;
    const kept = tableColumns.filter((columnId) => PHONE_COLUMNS.has(columnId));
    return kept.length ? kept : tableColumns;
  }, [isPhone, tableColumns]);

  const getDisplayColumnStyle = useCallback(
    (columnId) => {
      if (!isPhone) return getColumnStyle(columnId);
      const width = PHONE_COLUMN_WIDTHS[columnId];
      return width ? { width, minWidth: width, maxWidth: width } : undefined;
    },
    [isPhone, getColumnStyle],
  );

  return { displayColumns, getDisplayColumnStyle, showSelectionColumn: !isPhone };
}
