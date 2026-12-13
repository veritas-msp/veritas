import infraStyles from "./ReportSummaryInfrastructure.module.css";

export function ReportTableBlock({
  title,
  count,
  columns,
  rows,
  emptyMessage = "Aucune donnée.",
  wrapperClassName = "",
}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    if (!emptyMessage) return null;
    return <div className={infraStyles.infraTableEmpty}>{emptyMessage}</div>;
  }
  return (
    <div className={title ? infraStyles.tableBlock : undefined}>
      {title ? (
        <h5 className={infraStyles.tableBlockTitle}>
          {title}
          {count != null && <span className={infraStyles.tableBlockCount}>({count})</span>}
        </h5>
      ) : null}
      <div className={`${infraStyles.infraTableWrapper} ${wrapperClassName}`.trim()}>
        <table className={infraStyles.infraTable}>
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.id} className={infraStyles.infraTableHeaderCell}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => (
              <tr
                key={row._rowKey || row.id || row.key || rowIdx}
                className={infraStyles.infraTableRow}
              >
                {columns.map((col) => (
                  <td key={col.id} className={infraStyles.infraTableCell}>
                    {typeof col.render === "function"
                      ? col.render(row, rowIdx)
                      : (row[col.id] ?? "-")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
