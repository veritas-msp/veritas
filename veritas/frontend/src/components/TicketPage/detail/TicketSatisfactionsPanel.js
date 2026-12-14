import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import {
  UiKitCrmListToolbar,
  UiKitEmptyState,
  UiKitTable,
  uiKitTableStyles as tableKit,
} from "../../UiKit";
import { toast } from "react-toastify";
import { fetchTicketSatisfied } from "../../../api/tickets/tickets";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import SortIcon from "../../Misc/SortableHeader/SortIcon";
import styles from "../TicketPage.module.css";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import {
  computeSatisfactionAverage,
  resolveDisplayRatings,
} from "../../../utils/tickets/ticketSatisfactionCriteria";
import { getTicketSatisfactionCriteria } from "../../../i18n/ticketSatisfactionCriteriaI18n";
import {
  formatSatisfactionDate,
  getSatisfactionSentiment,
  getSatisfactionSentimentFilters,
} from "../../../utils/tickets/ticketSatisfactionUi";
import { getTicketPageCopy } from "../ticketPageI18n";
import { cycleSortState } from "../../Misc/SortableHeader/cycleSortState";
import { ChevronLeftIcon, ChevronRightIcon } from "../../Misc/Icons/AppIcons";

const LOCALE_BCP47 = {
  fr: "fr-FR",
  en: "en-GB",
  de: "de-DE",
  it: "it-IT",
  es: "es-ES",
};

function SatisfactionStars({ rating, starsAriaTemplate }) {
  const safeRating = Math.max(0, Math.min(5, Number(rating) || 0));
  return (
    <span
      className={styles.satisfactionStarsInline}
      aria-label={interpolate(starsAriaTemplate || "{rating}/5", {
        rating: String(safeRating),
      })}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Icon
          key={star}
          icon={star <= safeRating ? "mdi:star" : "mdi:star-outline"}
          className={
            star <= safeRating ? styles.satisfactionStarActive : styles.satisfactionStarMuted
          }
          aria-hidden
        />
      ))}
    </span>
  );
}
function SentimentBadge({ averageRating, sentimentLabels }) {
  const sentiment = getSatisfactionSentiment(averageRating, sentimentLabels);
  return (
    <span
      className={`${styles.satisfactionSentimentBadge} ${styles[`satisfactionSentiment_${sentiment.tone}`]}`}
    >
      {sentiment.label}
    </span>
  );
}

function formatCriteriaSummary(criteria, ratings) {
  const parts = (Array.isArray(criteria) ? criteria : []).map(({ key, label }) => {
    const score = ratings?.[key] ?? "-";
    const shortLabel =
      String(label || "")
        .trim()
        .split(/\s+/)[0] || key;
    return {
      short: `${shortLabel} ${score}`,
      full: `${label || key} ${score}/5`,
    };
  });
  return {
    summary: parts.map((part) => part.short).join(" · ") || "—",
    tooltip: parts.map((part) => part.full).join("\n"),
  };
}

export default function TicketSatisfactionsPanel({
  scope = "mine",
  onNavigate,
  leadingToolbarContent = null,
  trailingToolbarContent = null,
}) {
  const locale = useAppLocale();
  const pageCopy = useMemo(() => getTicketPageCopy(locale), [locale]);
  const sp = pageCopy.satisfiedPanel || {};
  const satisfactionCriteria = useMemo(() => getTicketSatisfactionCriteria(locale), [locale]);
  const sentimentFilters = useMemo(
    () => getSatisfactionSentimentFilters(sp.sentiments || {}),
    [sp.sentiments],
  );
  const localeTag = LOCALE_BCP47[locale] || "fr-FR";
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sentiment, setSentiment] = useState("");
  const [sortBy, setSortBy] = useState("created_at");
  const [sortDirection, setSortDirection] = useState("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const searchAbortRef = useRef(null);
  const formatFeedbackCount = (count) =>
    interpolate(Number(count) === 1 ? sp.feedbackCount : sp.feedbackCountPlural, {
      count: String(count),
    });
  const loadItems = useCallback(async () => {
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setLoading(true);
    try {
      const result = await fetchTicketSatisfied(
        {
          scope,
          search,
          sentiment,
          sortBy,
          sortDirection,
          limit: pageSize,
          offset: (currentPage - 1) * pageSize,
        },
        {
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      setItems(Array.isArray(result?.items) ? result.items : []);
      setTotalCount(Number(result?.total) || 0);
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) return;
      toast.error(error.message || sp.loadError || "Unable to load customer feedback.");
      setItems([]);
      setTotalCount(0);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [scope, search, sentiment, sortBy, sortDirection, pageSize, currentPage, sp.loadError]);
  useEffect(() => {
    setCurrentPage(1);
  }, [scope, search, sentiment, sortBy, sortDirection, pageSize]);
  useEffect(() => {
    loadItems();
    return () => searchAbortRef.current?.abort();
  }, [loadItems]);
  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(totalCount / pageSize)),
    [totalCount, pageSize],
  );
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);
  const handleSort = (column) => {
    const next = cycleSortState({
      column,
      sortBy,
      sortDirection,
      defaultSortBy: "created_at",
      defaultSortDirection: "desc",
      firstDirection: "desc",
    });
    setSortBy(next.sortBy);
    setSortDirection(next.sortDirection);
  };
  const resolveAssigneesLabel = (row) => {
    const assignees = Array.isArray(row.assignees) ? row.assignees : [];
    if (assignees.length > 0) {
      const labels = assignees.map((item) => item.name).filter(Boolean);
      if (labels.length > 0) return labels.join(", ");
    }
    return row.ticket?.assignedUserName || "-";
  };
  const columns = sp.columns || {};
  return (
    <div className={layout.listBody}>
      <div className={layout.listArea}>
        <div className={`${layout.panelCard} ${styles.viewsFinderPanel}`}>
          <UiKitCrmListToolbar
            className={styles.toolbarGrow}
            searchVariant="embedded"
            disableTooltips
            leading={leadingToolbarContent}
            searchValue={search}
            onSearchChange={setSearch}
            onSearchClear={() => setSearch("")}
            searchPlaceholder={sp.searchPlaceholder}
            searchAriaLabel={sp.searchAria}
            clearSearchLabel={sp.clearSearchAria}
            searchPending={loading}
            extraActions={
              <>
                <span className={layout.toolbarMeta}>{formatFeedbackCount(totalCount)}</span>
                <select
                  className={layout.sortSelect}
                  value={sentiment}
                  onChange={(e) => setSentiment(e.target.value)}
                  aria-label={sp.sentimentFilterAria}
                >
                  {sentimentFilters.map((item) => (
                    <option key={item.key || "all"} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
                {trailingToolbarContent}
              </>
            }
          />

          {loading ? (
            <div className={layout.stateBox}>
              <Icon icon="mdi:loading" className={layout.spinning} aria-hidden />
              <span>{sp.loading}</span>
            </div>
          ) : totalCount === 0 ? (
            <div className={layout.emptyStateInCard}>
              <UiKitEmptyState
                bare
                icon="mdi:star-outline"
                title={sp.emptyTitle}
                text={scope === "mine" ? sp.emptyMine : sp.emptyFiltered}
              />
            </div>
          ) : (
            <>
              <div className={styles.contentFadeUp}>
                <UiKitTable
                  fill
                  fadeTop
                  fadeTopInset="2.85rem"
                  className={tableKit.tableListFill}
                  deps={[items.length, pageSize, search, sentiment, sortBy, sortDirection]}
                >
                  <table
                    className={`${tableKit.table} ${tableKit.tableList} ${styles.table} ${styles.satisfactionTable}`}
                  >
                    <thead>
                      <tr>
                        <th onClick={() => handleSort("ticket_number")}>
                          <span className={styles.thSortInner}>
                            {columns.ticket}
                            <SortIcon
                              active={sortBy === "ticket_number"}
                              direction={sortDirection}
                            />
                          </span>
                        </th>
                        <th>{columns.company}</th>
                        <th>{columns.assignee}</th>
                        <th onClick={() => handleSort("rating")}>
                          <span className={styles.thSortInner}>
                            {columns.rating}
                            <SortIcon active={sortBy === "rating"} direction={sortDirection} />
                          </span>
                        </th>
                        <th>{columns.sentiment}</th>
                        <th>{columns.criteria}</th>
                        <th>{columns.comment}</th>
                        <th>{columns.author}</th>
                        <th onClick={() => handleSort("created_at")}>
                          <span className={styles.thSortInner}>
                            {columns.date}
                            <SortIcon active={sortBy === "created_at"} direction={sortDirection} />
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((row) => {
                        const ratings = resolveDisplayRatings(row);
                        const average = row.averageRating ?? computeSatisfactionAverage(ratings);
                        const ticket = row.ticket || {};
                        const criteria = formatCriteriaSummary(satisfactionCriteria, ratings);
                        return (
                          <tr
                            key={row.id}
                            className={styles.satisfactionRow}
                            onClick={() =>
                              onNavigate?.("TicketDetail", {
                                ticketId: ticket.id,
                                ticketNumber: ticket.ticketNumber,
                                title: ticket.title,
                              })
                            }
                            tabIndex={0}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                onNavigate?.("TicketDetail", {
                                  ticketId: ticket.id,
                                  ticketNumber: ticket.ticketNumber,
                                  title: ticket.title,
                                });
                              }
                            }}
                            role="link"
                          >
                            <td>
                              <span className={styles.ticketIdCell}>
                                #{ticket.ticketNumber || "-"}
                              </span>
                              <span className={styles.satisfactionTicketTitle}>
                                {ticket.title || sp.untitled}
                              </span>
                            </td>
                            <td>{ticket.clientName || "-"}</td>
                            <td>{resolveAssigneesLabel(row)}</td>
                            <td>
                              <div className={styles.satisfactionRatingCell}>
                                <SatisfactionStars
                                  rating={average}
                                  starsAriaTemplate={sp.starsAria}
                                />
                                <strong>{average}/5</strong>
                              </div>
                            </td>
                            <td>
                              <SentimentBadge
                                averageRating={average}
                                sentimentLabels={sp.sentiments}
                              />
                            </td>
                            <td>
                              <span
                                className={styles.satisfactionCriteriaCompact}
                                title={criteria.tooltip}
                              >
                                {criteria.summary}
                              </span>
                            </td>
                            <td>
                              <span className={styles.satisfactionMessageCell}>
                                {row.message?.trim() ? row.message.trim() : "-"}
                              </span>
                            </td>
                            <td>{row.authorName || sp.clientFallback}</td>
                            <td>{formatSatisfactionDate(row.createdAt, localeTag)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </UiKitTable>
              </div>

              <div className={layout.pagination}>
                <div className={layout.paginationLeft}>
                  <span className={layout.paginationLabel}>{sp.perPage}</span>
                  <select
                    className={layout.paginationSelect}
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    aria-label={sp.perPageAria}
                  >
                    {[10, 25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={layout.paginationRight}>
                  <button
                    type="button"
                    className={layout.pageBtn}
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    aria-label={sp.prevPageAria}
                  >
                    <ChevronLeftIcon />
                  </button>
                  <span className={layout.paginationInfo}>
                    {interpolate(sp.pageInfo || "Page {page} / {total} · {count}", {
                      page: String(currentPage),
                      total: String(totalPages),
                      count: formatFeedbackCount(totalCount),
                    })}
                  </span>
                  <button
                    type="button"
                    className={layout.pageBtn}
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    aria-label={sp.nextPageAria}
                  >
                    <ChevronRightIcon />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
