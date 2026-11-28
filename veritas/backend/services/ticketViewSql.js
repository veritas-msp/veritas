import { normalizeRules } from "./ticketViewRules.js";
function parseListValue(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}
function pushParam(values, value) {
  values.push(value);
  return `$${values.length}`;
}
function buildAssignedExpr(ctx) {
  const primaryAssignee = `LOWER(TRIM(COALESCE(ass_u.email, '') || ' ' || COALESCE(ass_u.username, '')))`;
  if (ctx.hasTicketAssignees) {
    return `LOWER(TRIM(${primaryAssignee} || ' ' || COALESCE((
      SELECT STRING_AGG(LOWER(TRIM(COALESCE(u.email, '') || ' ' || COALESCE(u.username, ''))), ' ')
      FROM v_b_ticket_assignees a
      JOIN v_b_users u ON u.id = a.user_id
      WHERE a.ticket_id = t.id
    ), '')))`;
  }
  return primaryAssignee;
}
function normalizeStatusCriterionValue(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (normalized === "open") return "new";
  return normalized;
}
function expandStatusList(list) {
  const expanded = new Set();
  for (const item of list) {
    const normalized = normalizeStatusCriterionValue(item);
    expanded.add(normalized);
    if (normalized === "new") {
      expanded.add("open");
    }
  }
  return [...expanded];
}
function buildTagsExistsSql(extraCondition = "") {
  return `EXISTS (
    SELECT 1
    FROM v_b_ticket_tag_links tl
    JOIN v_b_ticket_tags tg ON tg.id = tl.tag_id
    WHERE tl.ticket_id = t.id
    ${extraCondition ? `AND ${extraCondition}` : ""}
  )`;
}
function buildTagsCriterionSql(operator, criterion, values) {
  const noTagsSql = `NOT EXISTS (
    SELECT 1 FROM v_b_ticket_tag_links tl WHERE tl.ticket_id = t.id
  )`;
  const hasTagsSql = `EXISTS (
    SELECT 1 FROM v_b_ticket_tag_links tl WHERE tl.ticket_id = t.id
  )`;
  if (operator === "is_empty") return noTagsSql;
  if (operator === "is_not_empty") return hasTagsSql;
  if (operator === "in" || operator === "not_in") {
    const list = parseListValue(criterion?.value);
    if (list.length === 0) {
      return operator === "in" ? "FALSE" : "TRUE";
    }
    const params = list.map((item) => pushParam(values, item));
    const clause = buildTagsExistsSql(`LOWER(TRIM(tg.label)) IN (${params.join(", ")})`);
    return operator === "not_in" ? `NOT (${clause})` : clause;
  }
  const expected = String(criterion?.value ?? "")
    .trim()
    .toLowerCase();
  if (!expected) return "FALSE";
  const param = pushParam(values, expected);
  if (operator === "equals") {
    return buildTagsExistsSql(`LOWER(TRIM(tg.label)) = ${param}`);
  }
  if (operator === "not_equals") {
    return `NOT (${buildTagsExistsSql(`LOWER(TRIM(tg.label)) = ${param}`)})`;
  }
  if (operator === "starts_with") {
    return buildTagsExistsSql(`LOWER(TRIM(tg.label)) LIKE ${param} || '%'`);
  }
  if (operator === "ends_with") {
    return buildTagsExistsSql(`LOWER(TRIM(tg.label)) LIKE '%' || ${param}`);
  }
  if (operator === "not_contains") {
    return `NOT (${buildTagsExistsSql(`LOWER(TRIM(tg.label)) LIKE '%' || ${param} || '%'`)})`;
  }
  return buildTagsExistsSql(`LOWER(TRIM(tg.label)) LIKE '%' || ${param} || '%'`);
}
function buildAssignedUserIdCriterionSql(operator, criterion, values, ctx) {
  const rawValues =
    operator === "in" || operator === "not_in"
      ? parseListValue(criterion?.value)
      : [String(criterion?.value ?? "").trim()].filter(Boolean);
  if (rawValues.length === 0) {
    if (operator === "in") return "FALSE";
    if (operator === "not_in") return "TRUE";
    return "FALSE";
  }
  const currentUserId = String(ctx?.currentUserId || "")
    .trim()
    .toLowerCase();
  const normalizedValues = rawValues
    .map((value) => {
      const normalized = String(value).trim().toLowerCase();
      if (
        normalized === "__current_user__" ||
        normalized === "me" ||
        normalized === "current_user"
      ) {
        return currentUserId;
      }
      return normalized;
    })
    .filter(Boolean);
  if (normalizedValues.length === 0) {
    if (operator === "in") return "FALSE";
    if (operator === "not_in") return "TRUE";
    return "FALSE";
  }
  const teamMembershipExists = (userParams) => {
    if (!ctx.hasTicketAssigneeTeams) return null;
    return `EXISTS (
      SELECT 1 FROM v_b_ticket_assignee_teams tat
      JOIN v_b_team_members tm ON tm.team_id = tat.team_id
      WHERE tat.ticket_id = t.id AND LOWER(tm.user_id::text) IN (${userParams.join(", ")})
    )`;
  };
  if (operator === "equals") {
    const param = pushParam(values, normalizedValues[0]);
    const teamSql = teamMembershipExists([param]);
    if (ctx.hasTicketAssignees) {
      return `(LOWER(t.assigned_user_id::text) = ${param} OR EXISTS (
        SELECT 1 FROM v_b_ticket_assignees a
        WHERE a.ticket_id = t.id AND LOWER(a.user_id::text) = ${param}
      )${teamSql ? ` OR ${teamSql}` : ""})`;
    }
    return teamSql
      ? `(LOWER(t.assigned_user_id::text) = ${param} OR ${teamSql})`
      : `(LOWER(t.assigned_user_id::text) = ${param})`;
  }
  if (operator === "not_equals") {
    const param = pushParam(values, normalizedValues[0]);
    const teamSql = teamMembershipExists([param]);
    if (ctx.hasTicketAssignees) {
      return `(LOWER(COALESCE(t.assigned_user_id::text, '')) <> ${param} AND NOT EXISTS (
        SELECT 1 FROM v_b_ticket_assignees a
        WHERE a.ticket_id = t.id AND LOWER(a.user_id::text) = ${param}
      )${teamSql ? ` AND NOT (${teamSql})` : ""})`;
    }
    return teamSql
      ? `(LOWER(COALESCE(t.assigned_user_id::text, '')) <> ${param} AND NOT (${teamSql}))`
      : `(LOWER(COALESCE(t.assigned_user_id::text, '')) <> ${param})`;
  }
  if (operator === "in") {
    const params = normalizedValues.map((value) => pushParam(values, value));
    const teamSql = teamMembershipExists(params);
    if (ctx.hasTicketAssignees) {
      return `(
        LOWER(t.assigned_user_id::text) IN (${params.join(", ")})
        OR EXISTS (
          SELECT 1 FROM v_b_ticket_assignees a
          WHERE a.ticket_id = t.id AND LOWER(a.user_id::text) IN (${params.join(", ")})
        )
        ${teamSql ? `OR ${teamSql}` : ""}
      )`;
    }
    return teamSql
      ? `(LOWER(t.assigned_user_id::text) IN (${params.join(", ")}) OR ${teamSql})`
      : `(LOWER(t.assigned_user_id::text) IN (${params.join(", ")}))`;
  }
  if (operator === "not_in") {
    const params = normalizedValues.map((value) => pushParam(values, value));
    const teamSql = teamMembershipExists(params);
    if (ctx.hasTicketAssignees) {
      return `(
        (t.assigned_user_id IS NULL OR LOWER(t.assigned_user_id::text) NOT IN (${params.join(", ")}))
        AND NOT EXISTS (
          SELECT 1 FROM v_b_ticket_assignees a
          WHERE a.ticket_id = t.id AND LOWER(a.user_id::text) IN (${params.join(", ")})
        )
        ${teamSql ? `AND NOT (${teamSql})` : ""}
      )`;
    }
    return teamSql
      ? `((t.assigned_user_id IS NULL OR LOWER(t.assigned_user_id::text) NOT IN (${params.join(", ")})) AND NOT (${teamSql}))`
      : `(t.assigned_user_id IS NULL OR LOWER(t.assigned_user_id::text) NOT IN (${params.join(", ")}))`;
  }
  return null;
}
function resolveCurrentUserSentinel(value, ctx) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (normalized === "__current_user__" || normalized === "me" || normalized === "current_user") {
    return String(ctx?.currentUserId || "")
      .trim()
      .toLowerCase();
  }
  return normalized;
}
function buildPendingValidatorCriterionSql(operator, criterion, values, ctx) {
  if (!ctx?.hasValidationRequests) return "FALSE";
  if (operator === "is_empty") {
    return `NOT EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id AND vr.status = 'pending'
    )`;
  }
  if (operator === "is_not_empty") {
    return `EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id AND vr.status = 'pending'
    )`;
  }
  const rawValues =
    operator === "in" || operator === "not_in"
      ? parseListValue(criterion?.value)
      : [String(criterion?.value ?? "").trim()].filter(Boolean);
  const normalizedValues = rawValues
    .map((value) => resolveCurrentUserSentinel(value, ctx))
    .filter(Boolean);
  if (normalizedValues.length === 0) {
    if (operator === "in") return "FALSE";
    if (operator === "not_in") return "TRUE";
    return "FALSE";
  }
  if (operator === "equals") {
    const param = pushParam(values, normalizedValues[0]);
    return `EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id
        AND vr.status = 'pending'
        AND LOWER(vr.validator_user_id::text) = ${param}
    )`;
  }
  if (operator === "not_equals") {
    const param = pushParam(values, normalizedValues[0]);
    return `NOT EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id
        AND vr.status = 'pending'
        AND LOWER(vr.validator_user_id::text) = ${param}
    )`;
  }
  if (operator === "in") {
    const params = normalizedValues.map((value) => pushParam(values, value));
    return `EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id
        AND vr.status = 'pending'
        AND LOWER(vr.validator_user_id::text) IN (${params.join(", ")})
    )`;
  }
  if (operator === "not_in") {
    const params = normalizedValues.map((value) => pushParam(values, value));
    return `NOT EXISTS (
      SELECT 1 FROM v_b_ticket_validation_requests vr
      WHERE vr.ticket_id = t.id
        AND vr.status = 'pending'
        AND LOWER(vr.validator_user_id::text) IN (${params.join(", ")})
    )`;
  }
  return "FALSE";
}
function buildStatusCriterionSql(operator, criterion, values) {
  const rawValue = String(criterion?.value ?? "")
    .trim()
    .toLowerCase();
  if (!rawValue && !["is_empty", "is_not_empty", "in", "not_in"].includes(operator)) {
    return "FALSE";
  }
  if (operator === "is_empty") {
    return `(LOWER(COALESCE(t.status, '')) = '')`;
  }
  if (operator === "is_not_empty") {
    return `(LOWER(COALESCE(t.status, '')) <> '')`;
  }
  if (operator === "in" || operator === "not_in") {
    const list = expandStatusList(parseListValue(criterion?.value));
    if (list.length === 0) {
      return operator === "in" ? "FALSE" : "TRUE";
    }
    const params = list.map((item) => pushParam(values, item));
    const clause = `LOWER(COALESCE(t.status, '')) IN (${params.join(", ")})`;
    return operator === "not_in" ? `NOT (${clause})` : clause;
  }
  if (operator === "equals") {
    if (rawValue === "open" || rawValue === "active" || rawValue === "ouverts") {
      return `(LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed'))`;
    }
    if (rawValue === "new") {
      return `(LOWER(COALESCE(t.status, '')) IN ('new', 'open'))`;
    }
    const param = pushParam(values, normalizeStatusCriterionValue(rawValue));
    return `(LOWER(CASE WHEN t.status = 'open' THEN 'new' ELSE COALESCE(t.status, '') END) = ${param})`;
  }
  if (operator === "not_equals") {
    if (rawValue === "open" || rawValue === "active" || rawValue === "ouverts") {
      return `(LOWER(COALESCE(t.status, '')) IN ('resolved', 'closed'))`;
    }
    if (rawValue === "new") {
      return `(LOWER(COALESCE(t.status, '')) NOT IN ('new', 'open'))`;
    }
    const param = pushParam(values, normalizeStatusCriterionValue(rawValue));
    return `(LOWER(CASE WHEN t.status = 'open' THEN 'new' ELSE COALESCE(t.status, '') END) <> ${param})`;
  }
  const param = pushParam(values, normalizeStatusCriterionValue(rawValue));
  const fieldExpr = buildFieldExpr("status", {});
  if (operator === "starts_with") return `(${fieldExpr} LIKE ${param} || '%')`;
  if (operator === "ends_with") return `(${fieldExpr} LIKE '%' || ${param})`;
  if (operator === "not_contains") return `(${fieldExpr} NOT LIKE '%' || ${param} || '%')`;
  return `(${fieldExpr} LIKE '%' || ${param} || '%')`;
}
function buildRequesterExpr(ctx) {
  if (ctx.hasRequesterContact) {
    return `LOWER(TRIM(COALESCE((
      SELECT TRIM(CONCAT(COALESCE(ct.prenom, ''), ' ', COALESCE(ct.nom, '')))
      FROM v_b_contacts ct
      WHERE ct.id = t.requester_contact_id
    ), req_u.email, (
      SELECT m.from_address
      FROM v_b_ticket_email_messages m
      WHERE m.ticket_id = t.id
        AND LOWER(COALESCE(m.direction, 'inbound')) = 'inbound'
        AND NULLIF(BTRIM(m.from_address), '') IS NOT NULL
      ORDER BY m.created_at ASC NULLS LAST
      LIMIT 1
    ), '')))`;
  }
  return `LOWER(COALESCE(req_u.email, (
    SELECT m.from_address
    FROM v_b_ticket_email_messages m
    WHERE m.ticket_id = t.id
      AND LOWER(COALESCE(m.direction, 'inbound')) = 'inbound'
      AND NULLIF(BTRIM(m.from_address), '') IS NOT NULL
    ORDER BY m.created_at ASC NULLS LAST
    LIMIT 1
  ), ''))`;
}
function buildCategorySectionExpr(ctx) {
  const family = String(ctx?.ticketFamily || "support").toLowerCase();
  const table = family === "sales" ? "v_b_sales_ticket_categories" : "v_b_ticket_categories";
  return `LOWER(COALESCE((
    SELECT cat.section
    FROM ${table} cat
    WHERE LOWER(TRIM(cat.name)) = LOWER(TRIM(COALESCE(t.category, '')))
    LIMIT 1
  ), ''))`;
}
function buildFieldExpr(field, ctx) {
  const key = String(field || "").trim();
  switch (key) {
    case "title":
      return "LOWER(COALESCE(t.title, ''))";
    case "description":
      return "LOWER(COALESCE(t.description, ''))";
    case "type":
      return "LOWER(CASE WHEN t.type = 'request' THEN 'demande' ELSE COALESCE(t.type, '') END)";
    case "section":
      return buildCategorySectionExpr(ctx);
    case "category":
      return "LOWER(COALESCE(t.category, ''))";
    case "status":
      return "LOWER(CASE WHEN t.status = 'open' THEN 'new' ELSE COALESCE(t.status, '') END)";
    case "priority":
      return "LOWER(COALESCE(t.priority, ''))";
    case "channel":
      return "LOWER(COALESCE(t.channel, ''))";
    case "client_id":
      return "LOWER(COALESCE(t.client_id::text, ''))";
    case "assigned_user_id":
      return "LOWER(COALESCE(t.assigned_user_id::text, ''))";
    case "requester_contact_id":
      return ctx.hasRequesterContact ? "LOWER(COALESCE(t.requester_contact_id::text, ''))" : "''";
    case "requester_user_id":
      return "LOWER(COALESCE(t.requester_user_id::text, ''))";
    case "ticket_number":
      return "LOWER(COALESCE(t.ticket_number::text, ''))";
    case "client_name":
      return "LOWER(COALESCE(c.name, ''))";
    case "assigned":
      return buildAssignedExpr(ctx);
    case "requester":
      return buildRequesterExpr(ctx);
    default:
      return "''";
  }
}
function isIdField(field) {
  return ["client_id", "assigned_user_id", "requester_contact_id", "requester_user_id"].includes(
    String(field || "").trim(),
  );
}
function isTruthyFlagValue(value) {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return !normalized || ["1", "true", "yes", "oui", "y"].includes(normalized);
}
function jsonFlagTrueSql(jsonExpr) {
  // Avoid `::boolean` on '' which aborts the whole COUNT query.
  return `LOWER(COALESCE(${jsonExpr}, '')) IN ('true', 't', '1', 'yes')`;
}
function jsonNumericSql(jsonExpr) {
  return `CASE
    WHEN COALESCE(${jsonExpr}, '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (${jsonExpr})::numeric
    ELSE NULL
  END`;
}
function jsonTimestampSql(jsonExpr) {
  return `CASE
    WHEN COALESCE(${jsonExpr}, '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN (${jsonExpr})::timestamptz
    ELSE NULL
  END`;
}
function buildSlaPriorityHoursSql(phase) {
  // phase: 'firstResponseHours' | 'resolutionHours' — matches frontend defaults
  const defaults = {
    firstResponseHours: {
      urgent: 1,
      high: 2,
      normal: 4,
      low: 8,
    },
    resolutionHours: {
      urgent: 4,
      high: 8,
      normal: 24,
      low: 48,
    },
  };
  const d = defaults[phase] || defaults.firstResponseHours;
  const p = `LOWER(COALESCE(NULLIF(TRIM(t.priority), ''), 'normal'))`;
  const fromContrat = (key) =>
    jsonNumericSql(`c.contrat->'sla'->'byPriority'->'${key}'->>'${phase}'`);
  return `CASE ${p}
    WHEN 'urgent' THEN COALESCE(${fromContrat("urgent")}, ${d.urgent})
    WHEN 'high' THEN COALESCE(${fromContrat("high")}, ${d.high})
    WHEN 'low' THEN COALESCE(${fromContrat("low")}, ${d.low})
    ELSE COALESCE(${fromContrat("normal")}, ${d.normal})
  END`;
}
function buildSlaBreachedSql(ctx) {
  if (!ctx.hasSlaInfo) return "FALSE";
  const statusExpr = `LOWER(COALESCE(t.status, ''))`;
  const normalizedStatus = `LOWER(CASE WHEN t.status = 'open' THEN 'new' ELSE COALESCE(t.status, '') END)`;
  const openSql = `${statusExpr} NOT IN ('resolved', 'closed')`;
  const firstDueStored = jsonTimestampSql("t.sla_info->>'firstResponseDueAt'");
  const resolutionDueStored = jsonTimestampSql("t.sla_info->>'resolutionDueAt'");
  const firstAtStored = jsonTimestampSql("t.sla_info->>'firstResponseAt'");
  const frHours = buildSlaPriorityHoursSql("firstResponseHours");
  const resHours = buildSlaPriorityHoursSql("resolutionHours");
  // UI synthesizes deadlines from contrat/defaults when sla_info is incomplete.
  const firstDueEffective = `COALESCE(${firstDueStored}, t.created_at + (${frHours}) * INTERVAL '1 hour')`;
  const resolutionDueEffective = `COALESCE(
    ${resolutionDueStored},
    CASE
      WHEN ${firstAtStored} IS NOT NULL
      THEN ${firstAtStored} + (${resHours}) * INTERVAL '1 hour'
      ELSE NULL
    END
  )`;
  return `(
    ${openSql}
    AND (
      ${jsonFlagTrueSql("t.sla_info->>'firstResponseBreached'")}
      OR ${jsonFlagTrueSql("t.sla_info->>'resolutionBreached'")}
      OR (
        ${normalizedStatus} = 'new'
        AND ${firstDueEffective} < NOW()
      )
      OR (
        ${normalizedStatus} <> 'new'
        AND ${resolutionDueEffective} IS NOT NULL
        AND ${resolutionDueEffective} < NOW()
      )
      OR (
        -- Encore sans 1re réponse alors que le statut a déjà avancé
        ${normalizedStatus} <> 'new'
        AND ${firstAtStored} IS NULL
        AND ${firstDueEffective} < NOW()
      )
    )
  )`;
}
function buildNeedsPlanningSql(ctx) {
  const openSql = `LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed')`;
  if (!ctx.hasEventsTicketId) return openSql;
  return `(
    ${openSql}
    AND NOT EXISTS (
      SELECT 1 FROM v_b_events e
      WHERE e.ticket_id = t.id
    )
  )`;
}
function buildBooleanFlagCriterionSql(actualSql, operator, criterion) {
  const expected = isTruthyFlagValue(criterion?.value);
  if (operator === "is_empty") return `NOT (${actualSql})`;
  if (operator === "is_not_empty") return `(${actualSql})`;
  if (operator === "not_equals") return expected ? `NOT (${actualSql})` : `(${actualSql})`;
  return expected ? `(${actualSql})` : `NOT (${actualSql})`;
}
function buildCriterionSql(criterion, values, ctx) {
  const operator = String(criterion?.operator || "contains").trim();
  const rawField = String(criterion?.field || "").trim();
  if (rawField === "tags") {
    return buildTagsCriterionSql(operator, criterion, values);
  }
  if (rawField === "is_major_incident") {
    const actualSql = ctx.hasMajorIncident
      ? `COALESCE(t.is_major_incident, false) = true`
      : "FALSE";
    return buildBooleanFlagCriterionSql(actualSql, operator, criterion);
  }
  if (rawField === "sla_breached") {
    return buildBooleanFlagCriterionSql(buildSlaBreachedSql(ctx), operator, criterion);
  }
  if (rawField === "needs_planning") {
    return buildBooleanFlagCriterionSql(buildNeedsPlanningSql(ctx), operator, criterion);
  }
  if (rawField === "assigned_user_id") {
    if (operator === "is_empty") {
      if (ctx.hasTicketAssignees || ctx.hasTicketAssigneeTeams) {
        return `(t.assigned_user_id IS NULL${
          ctx.hasTicketAssignees
            ? ` AND NOT EXISTS (
          SELECT 1 FROM v_b_ticket_assignees a WHERE a.ticket_id = t.id
        )`
            : ""
        }${
          ctx.hasTicketAssigneeTeams
            ? ` AND NOT EXISTS (
          SELECT 1 FROM v_b_ticket_assignee_teams tat WHERE tat.ticket_id = t.id
        )`
            : ""
        })`;
      }
      return "t.assigned_user_id IS NULL";
    }
    if (operator === "is_not_empty") {
      if (ctx.hasTicketAssignees || ctx.hasTicketAssigneeTeams) {
        return `(t.assigned_user_id IS NOT NULL${
          ctx.hasTicketAssignees
            ? ` OR EXISTS (
          SELECT 1 FROM v_b_ticket_assignees a WHERE a.ticket_id = t.id
        )`
            : ""
        }${
          ctx.hasTicketAssigneeTeams
            ? ` OR EXISTS (
          SELECT 1 FROM v_b_ticket_assignee_teams tat WHERE tat.ticket_id = t.id
        )`
            : ""
        })`;
      }
      return "t.assigned_user_id IS NOT NULL";
    }
    const assignedSql = buildAssignedUserIdCriterionSql(operator, criterion, values, ctx);
    if (assignedSql) return assignedSql;
  }
  if (rawField === "pending_validator_user_id") {
    return buildPendingValidatorCriterionSql(operator, criterion, values, ctx);
  }
  if (rawField === "status") {
    return buildStatusCriterionSql(operator, criterion, values);
  }
  const fieldExpr = buildFieldExpr(rawField, ctx);
  if (operator === "is_empty") {
    if (isIdField(rawField)) {
      const column =
        rawField === "requester_contact_id" && !ctx.hasRequesterContact ? null : `t.${rawField}`;
      return column ? `${column} IS NULL` : "TRUE";
    }
    return `(${fieldExpr} = '')`;
  }
  if (operator === "is_not_empty") {
    if (isIdField(rawField)) {
      const column =
        rawField === "requester_contact_id" && !ctx.hasRequesterContact ? null : `t.${rawField}`;
      return column ? `${column} IS NOT NULL` : "FALSE";
    }
    return `(${fieldExpr} <> '')`;
  }
  if (operator === "in" || operator === "not_in") {
    const list = parseListValue(criterion?.value);
    if (list.length === 0) {
      return operator === "in" ? "FALSE" : "TRUE";
    }
    const params = list.map((item) => pushParam(values, item));
    const clause = `${fieldExpr} IN (${params.join(", ")})`;
    return operator === "not_in" ? `NOT (${clause})` : clause;
  }
  let expected = String(criterion?.value ?? "")
    .trim()
    .toLowerCase();
  if (rawField === "status") {
    expected = normalizeStatusCriterionValue(expected);
  }
  if (!expected) return "FALSE";
  const param = pushParam(values, expected);
  if (operator === "equals") return `(${fieldExpr} = ${param})`;
  if (operator === "not_equals") return `(${fieldExpr} <> ${param})`;
  if (operator === "starts_with") return `(${fieldExpr} LIKE ${param} || '%')`;
  if (operator === "ends_with") return `(${fieldExpr} LIKE '%' || ${param})`;
  if (operator === "not_contains") return `(${fieldExpr} NOT LIKE '%' || ${param} || '%')`;
  return `(${fieldExpr} LIKE '%' || ${param} || '%')`;
}
function buildFilterChainSql(children, values, ctx) {
  const nodes = (children || []).filter(Boolean);
  if (nodes.length === 0) return null;
  const parts = [];
  nodes.forEach((node, index) => {
    const fragment =
      node.type === "group"
        ? buildFilterGroupSql(node, values, ctx)
        : buildCriterionSql(node, values, ctx);
    if (!fragment) return;
    if (index === 0) {
      parts.push(`(${fragment})`);
      return;
    }
    const connector = node.connector === "or" ? "OR" : "AND";
    parts.push(`${connector} (${fragment})`);
  });
  return parts.length > 0 ? parts.join(" ") : null;
}
function buildFilterGroupSql(group, values, ctx) {
  return buildFilterChainSql(group?.children, values, ctx);
}
export function buildViewRulesWhere(rulesInput, values, ctx) {
  const rules = normalizeRules(rulesInput);
  if (rules.filterRoot?.children?.length) {
    return buildFilterChainSql(rules.filterRoot.children, values, ctx);
  }
  const criteria = (rules.criteria || []).filter((c) => c && String(c.field || "").trim());
  if (criteria.length === 0) return null;
  const fragments = criteria
    .map((criterion) => buildCriterionSql(criterion, values, ctx))
    .filter(Boolean);
  if (fragments.length === 0) return null;
  const joiner = rules.matchMode === "any" ? " OR " : " AND ";
  return fragments.map((fragment) => `(${fragment})`).join(joiner);
}
export function appendStatusFilterWhere(statusFilter, where, values) {
  const normalized = String(statusFilter || "")
    .trim()
    .toLowerCase();
  if (!normalized) return;
  if (normalized === "new") {
    where.push(`t.status IN ('open', 'new')`);
    return;
  }
  where.push(`t.status = ${pushParam(values, normalized)}`);
}
export function appendTypeFilterWhere(typeFilter, where, values) {
  const normalized = String(typeFilter || "")
    .trim()
    .toLowerCase();
  if (!normalized) return;
  if (normalized === "demande") {
    where.push(`LOWER(COALESCE(t.type, '')) IN ('demande', 'request')`);
    return;
  }
  where.push(`LOWER(COALESCE(t.type, '')) = ${pushParam(values, normalized)}`);
}
export function appendSearchWhere(search, where, values, ctx) {
  const term = String(search || "")
    .trim()
    .toLowerCase();
  if (!term) return;
  const param = pushParam(values, `%${term}%`);
  const parts = [
    `LOWER(COALESCE(t.title, '')) LIKE ${param}`,
    `LOWER(COALESCE(t.description, '')) LIKE ${param}`,
    `LOWER(COALESCE(t.ticket_number::text, '')) LIKE ${param}`,
    `LOWER('#' || COALESCE(t.ticket_number::text, '')) LIKE ${param}`,
    `LOWER(COALESCE(t.category, '')) LIKE ${param}`,
    `LOWER(COALESCE(t.channel, '')) LIKE ${param}`,
    `LOWER(CASE LOWER(COALESCE(t.channel, ''))
      WHEN 'web' THEN 'web'
      WHEN 'phone' THEN 'phone telephone téléphone telefon telefono teléfono'
      WHEN 'email' THEN 'email e-mail'
      WHEN 'chat' THEN 'chat'
      WHEN 'api' THEN 'api'
      WHEN 'whatsapp' THEN 'whatsapp'
      ELSE COALESCE(t.channel, '')
    END) LIKE ${param}`,
    `LOWER(COALESCE(c.name, '')) LIKE ${param}`,
    `LOWER(COALESCE(c.client_number, '')) LIKE ${param}`,
    `LOWER(COALESCE(ass_u.email, '')) LIKE ${param}`,
    `LOWER(COALESCE(ass_u.username, '')) LIKE ${param}`,
    `LOWER(COALESCE(req_u.email, '')) LIKE ${param}`,
    `LOWER(COALESCE(req_u.username, '')) LIKE ${param}`,
    `LOWER(CASE WHEN t.status IN ('open', 'new') THEN 'new nouveau nouveaux new neu nuovo nuevo'
      WHEN t.status = 'in_progress' THEN 'in_progress en cours in progress in bearbeitung in corso en curso'
      WHEN t.status = 'pending' THEN 'pending en attente wartend in attesa en espera'
      WHEN t.status = 'resolved' THEN 'resolved resolu résolu gelöst risolto resuelto'
      WHEN t.status = 'closed' THEN 'closed clos geschlossen chiuso cerrado'
      ELSE COALESCE(t.status, '')
    END) LIKE ${param}`,
    `LOWER(CASE LOWER(COALESCE(t.priority, ''))
      WHEN 'low' THEN 'low basse niedrig bassa baja'
      WHEN 'normal' THEN 'normal normale'
      WHEN 'high' THEN 'high haute hoch alta'
      WHEN 'urgent' THEN 'urgent urgente dringend'
      ELSE COALESCE(t.priority, '')
    END) LIKE ${param}`,
    `LOWER(CASE
      WHEN t.type IN ('request', 'demande') THEN 'demande request anfrage richiesta solicitud'
      WHEN t.type IN ('probleme', 'problem') THEN 'probleme problème problem problema'
      WHEN t.type IN ('changement', 'change') THEN 'changement change änderung cambio modifica'
      WHEN t.type = 'incident' THEN 'incident vorfall incidente'
      ELSE COALESCE(t.type, '')
    END) LIKE ${param}`,
    `${buildRequesterExpr(ctx)} LIKE ${param}`,
    `${buildAssignedExpr(ctx)} LIKE ${param}`,
    `TO_CHAR(t.created_at, 'YYYY-MM-DD') LIKE ${param}`,
    `TO_CHAR(t.created_at, 'DD/MM/YYYY') LIKE ${param}`,
    `TO_CHAR(t.updated_at, 'YYYY-MM-DD') LIKE ${param}`,
    `TO_CHAR(t.updated_at, 'DD/MM/YYYY') LIKE ${param}`,
    `LOWER(COALESCE((
      SELECT STRING_AGG(LOWER(TRIM(COALESCE(u.email, '') || ' ' || COALESCE(u.username, ''))), ' ')
      FROM v_b_ticket_watchers w
      JOIN v_b_users u ON u.id = w.user_id
      WHERE w.ticket_id = t.id
    ), '')) LIKE ${param}`,
  ];
  if (ctx?.hasTicketTags) {
    parts.push(`EXISTS (
      SELECT 1
      FROM v_b_ticket_tag_links tl
      JOIN v_b_ticket_tags tg ON tg.id = tl.tag_id
      WHERE tl.ticket_id = t.id
        AND LOWER(TRIM(tg.label)) LIKE ${param}
    )`);
  }
  where.push(`(${parts.join(" OR ")})`);
}
const SORT_COLUMNS = {
  ticket_number: "t.ticket_number",
  title: "LOWER(COALESCE(t.title, ''))",
  channel: "LOWER(COALESCE(t.channel, ''))",
  category: "LOWER(COALESCE(t.category, ''))",
  client: "LOWER(COALESCE(c.name, ''))",
  requester: buildRequesterExpr,
  assigned: buildAssignedExpr,
  followers: `(SELECT COUNT(*)::int FROM v_b_ticket_watchers w WHERE w.ticket_id = t.id)`,
  status:
    "CASE LOWER(CASE WHEN t.status = 'open' THEN 'new' ELSE COALESCE(t.status, '') END) WHEN 'new' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'pending' THEN 3 WHEN 'resolved' THEN 4 WHEN 'closed' THEN 5 ELSE 99 END",
  type: "LOWER(CASE WHEN t.type = 'request' THEN 'demande' ELSE COALESCE(t.type, '') END)",
  kind: "LOWER(CASE WHEN t.type = 'request' THEN 'demande' ELSE COALESCE(t.type, '') END)",
  priority:
    "CASE LOWER(COALESCE(t.priority, '')) WHEN 'low' THEN 1 WHEN 'normal' THEN 2 WHEN 'high' THEN 3 WHEN 'urgent' THEN 4 ELSE 99 END",
  progress_percent: "COALESCE(t.progress_percent, -1)",
  sla: "t.updated_at",
  created_at: "t.created_at",
  updated_at: "t.updated_at",
};
export function buildOrderBySql(sortBy, sortDirection, ctx) {
  const direction = String(sortDirection || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
  const key = String(sortBy || "updated_at").trim();
  const columnDef = SORT_COLUMNS[key] || SORT_COLUMNS.updated_at;
  const columnExpr = typeof columnDef === "function" ? columnDef(ctx) : columnDef;
  return `${columnExpr} ${direction} NULLS LAST, t.id ${direction}`;
}
