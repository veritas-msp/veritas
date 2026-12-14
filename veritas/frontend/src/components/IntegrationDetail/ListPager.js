import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { useCommonCopy } from "../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../hooks/useDefaultPageSize";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { formatPageInfo } from "../../i18n/commonI18n";
import { interpolate } from "../../i18n/translate";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Page courante d'une liste : taille par défaut de l'application, retour en page 1 quand
 * la liste change (filtre, recherche), page ramenée dans les bornes.
 * @param {number} total nombre d'éléments
 * @param {any[]} [resetKeys] valeurs qui ramènent en page 1
 */
export function useListPage(total, resetKeys = []) {
  const [pageSize, setPageSize] = useDefaultPageSize();
  const [page, setPage] = useState(1);
  const size = Number(pageSize) > 0 ? Number(pageSize) : 25;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, totalPages);
  useEffect(() => {
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, ...resetKeys]);
  return {
    page: current,
    pageSize: size,
    totalPages,
    total,
    start: (current - 1) * size,
    setPage,
    setPageSize,
  };
}

/** Pied de liste : taille de page, plage affichée, page précédente / suivante. */
export function ListPager({ pager, disabled = false }) {
  const common = useCommonCopy();
  const locale = useAppLocale();
  if (!pager || pager.total <= PAGE_SIZE_OPTIONS[0]) return null;
  const { page, pageSize, totalPages, total, start, setPage, setPageSize } = pager;
  return (
    <div className={`${layout.pagination} ${layout.paginationEmbedded}`}>
      <div className={layout.paginationLeft}>
        <span className={layout.paginationLabel}>{common.perPage}</span>
        <select
          className={layout.paginationSelect}
          value={pageSize}
          onChange={(event) => setPageSize(Number(event.target.value))}
          disabled={disabled}
          aria-label={common.perPage}
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
        <span className={layout.paginationInfo}>
          {interpolate(common.rangeInfo || "{start}–{end} / {total}", {
            start: String(total ? start + 1 : 0),
            end: String(Math.min(total, start + pageSize)),
            total: String(total),
          })}
        </span>
      </div>
      <div className={layout.paginationRight}>
        <button
          type="button"
          className={layout.pageBtn}
          onClick={() => setPage(Math.max(1, page - 1))}
          disabled={disabled || page <= 1}
          aria-label={common.prevPage}
        >
          <Icon icon="mdi:chevron-left" aria-hidden />
        </button>
        <span className={layout.paginationInfo}>{formatPageInfo(locale, page, totalPages)}</span>
        <button
          type="button"
          className={layout.pageBtn}
          onClick={() => setPage(Math.min(totalPages, page + 1))}
          disabled={disabled || page >= totalPages}
          aria-label={common.nextPage}
        >
          <Icon icon="mdi:chevron-right" aria-hidden />
        </button>
      </div>
    </div>
  );
}
