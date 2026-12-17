import { ensureProfilesSchema } from "./ensureProfilesSchema.js";
import { ensureUserProfilesSchema } from "./ensureUserProfilesSchema.js";
import { ensureSessionRevocationSchema } from "./ensureSessionRevocationSchema.js";
import { ensureTeamsSchema } from "./ensureTeamsSchema.js";
import { ensureSslSchema } from "./ensureSslSchema.js";
import { ensureTicketViewsSchema } from "./ensureTicketViewsSchema.js";
import { ensureTicketTrashSchema } from "./ensureTicketTrashSchema.js";
import { ensureUserNotificationsSchema } from "./ensureUserNotificationsSchema.js";
import { ensureTicketEmailThreadSchema } from "./ensureTicketEmailThreadSchema.js";
import { ensureTicketSideConversationsSchema } from "./ensureTicketSideConversationsSchema.js";
import { ensureTicketCommentUpdatedAtSchema } from "./ensureTicketCommentUpdatedAtSchema.js";
import { ensureTicketCommentRevisionsSchema } from "./ensureTicketCommentRevisionsSchema.js";
import { ensureMailCollectSettingsSchema } from "./ensureMailCollectSettingsSchema.js";
import { ensureIntegrationTenantsSchema } from "./ensureIntegrationTenantsSchema.js";
import { ensureClientVaultSecretsSchema } from "./ensureClientVaultSecretsSchema.js";
import { ensureTicketMajorIncidentSchema } from "./ensureTicketMajorIncidentSchema.js";
import { ensureTicketActivitySchema } from "./ensureTicketActivitySchema.js";
import { ensureTicketValidationRequestsSchema } from "./ensureTicketValidationRequestsSchema.js";
import { ensureMonitoringAutomationSchema } from "./ensureMonitoringAutomationSchema.js";
import { ensureSupervisionAlertsSchema } from "./ensureSupervisionAlertsSchema.js";
import { ensureEquipmentMonitoringExclusionsSchema } from "./ensureEquipmentMonitoringExclusionsSchema.js";
import { ensureSupervisionAlertRulesSchema } from "./ensureSupervisionAlertRulesSchema.js";
import { ensureCheckmkSyncRunsSchema } from "./ensureCheckmkSyncRunsSchema.js";
import { ensureCheckmkMappingColumnsSchema } from "./ensureCheckmkMappingColumnsSchema.js";
import { ensurePermissionsSchema } from "./ensurePermissionsSchema.js";
import { ensureSalesTicketCategoriesSchema } from "./ensureSalesTicketCategoriesSchema.js";
import { ensureContactClientLinksSchema } from "./ensureContactClientLinksSchema.js";
import { ensureContactSiteLinksSchema } from "./ensureContactSiteLinksSchema.js";
import { ensureKpiReportSchedulesSchema } from "./ensureKpiReportSchedulesSchema.js";
import { ensurePortalTicketRoleSchema } from "./ensurePortalTicketRoleSchema.js";
import { ensureKnowledgeArticlesSchema } from "./ensureKnowledgeArticlesSchema.js";
import { ensureAzureMfaSchema } from "./ensureAzureMfaSchema.js";
import { ensurePrestatairesSchema } from "./ensurePrestatairesSchema.js";
import { ensureEntitySubscriptionsSchema } from "./ensureEntitySubscriptionsSchema.js";
import { ensurePortalLoginEventsSchema } from "./ensurePortalLoginEventsSchema.js";
import { ensureClientImpactMapSchema } from "./ensureClientImpactMapSchema.js";
import { ensureRmmAgentPlatformSchema } from "./ensureRmmAgentPlatformSchema.js";
import { ensureRmmJobsSchema } from "./ensureRmmJobsSchema.js";
import { ensureReportTemplatesSchema } from "./ensureReportTemplatesSchema.js";
import { ensureProjectsSchema } from "./ensureProjectsSchema.js";
import { ensurePlanningToursSchema } from "./ensurePlanningToursSchema.js";
import { ensureAuditLogSchema } from "./ensureAuditLogSchema.ts";
import { ensurePatchManagementSchema } from "./ensurePatchManagementSchema.js";
import { runIncrementalAvrilMigrations } from "../../utils/schema/incrementalAvrilMigrations.js";
import { runWithoutAudit } from "../../utils/platform/auditContext.ts";
/**
 * Schema upgrades rewrite reference rows (profiles, permissions, default settings…): these
 * are not changes made by someone and stay out of the audit log.
 */
export async function runPostSetupSchemaMigrations() {
  await runWithoutAudit(runSchemaMigrations);
}
async function runSchemaMigrations() {
  await ensureProfilesSchema();
  await ensureUserProfilesSchema();
  await ensureSessionRevocationSchema();
  await ensurePermissionsSchema();
  await ensureTeamsSchema();
  await ensureSslSchema();
  await ensureTicketViewsSchema();
  await ensureTicketTrashSchema();
  await ensureUserNotificationsSchema();
  await ensureEntitySubscriptionsSchema();
  await ensurePortalLoginEventsSchema();
  await ensureClientImpactMapSchema();
  await ensureTicketEmailThreadSchema();
  await ensureTicketSideConversationsSchema();
  await ensureTicketCommentUpdatedAtSchema();
  await ensureTicketCommentRevisionsSchema();
  await ensureMailCollectSettingsSchema();
  await ensureIntegrationTenantsSchema();
  await ensureClientVaultSecretsSchema();
  await ensureTicketMajorIncidentSchema();
  await ensureTicketActivitySchema();
  await ensureTicketValidationRequestsSchema();
  await ensureMonitoringAutomationSchema();
  await ensureSupervisionAlertsSchema();
  await ensureEquipmentMonitoringExclusionsSchema();
  await ensureSupervisionAlertRulesSchema();
  await ensureCheckmkSyncRunsSchema();
  await ensureCheckmkMappingColumnsSchema();
  await ensureSalesTicketCategoriesSchema();
  await ensureContactClientLinksSchema();
  await ensureContactSiteLinksSchema();
  await ensureKpiReportSchedulesSchema();
  await ensurePortalTicketRoleSchema();
  await ensureKnowledgeArticlesSchema();
  await ensureAzureMfaSchema();
  await ensurePrestatairesSchema();
  try {
    await runIncrementalAvrilMigrations();
  } catch (err) {
    console.error("[post-setup] Incremental migrations failed:", err.message);
  }
  // Re-run after incremental patches (documents_enabled, Super Admin SQL, etc.)
  await ensureProfilesSchema();
  await ensureUserProfilesSchema();
  await ensurePermissionsSchema();
  await ensureSalesTicketCategoriesSchema();
  await ensureContactClientLinksSchema();
  await ensureContactSiteLinksSchema();
  await ensurePortalTicketRoleSchema();
  await ensureKnowledgeArticlesSchema();
  await ensurePrestatairesSchema();
  await ensureEntitySubscriptionsSchema();
  await ensurePortalLoginEventsSchema();
  await ensureSupervisionAlertRulesSchema();
  await ensureCheckmkSyncRunsSchema();
  await ensureCheckmkMappingColumnsSchema();
  // After incremental patches: older installs get v_b_rmm_agents from them.
  await ensureRmmAgentPlatformSchema();
  await ensureRmmJobsSchema();
  await ensurePatchManagementSchema();
  await ensureReportTemplatesSchema();
  await ensureProjectsSchema();
  await ensurePlanningToursSchema();
  // Last: puts the audit trigger on every table, the ones created above included.
  await ensureAuditLogSchema();
}
