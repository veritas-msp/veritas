# Veritas: Community & Pro Editions

> Public reference for the Open Core model (Community AGPL + Pro commercial).  
> Last updated: December 2026. This page describes what the code enforces; when the two disagree, the code wins and this page is the bug.

---

## 1. Business model

| Edition | Distribution | Code license | Price |
|---------|--------------|--------------|-------|
| **Community** | Open source, self-hosted | [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html) | Free |
| **Pro** | Same code + license key | Veritas commercial license | Subscription, per user (§1.1) |
| **Advanced** | Commercial offer | Veritas commercial license | On quote |

**Chosen model:** Open Core. The PSA core, the supervision center, assets, cybersecurity dashboards, the knowledge base and the RMM agent are public and usable on their own; Pro adds billable services, scheduling, projects, reports and KPIs, customization and the integrations listed in §2.7.

The application only knows two editions, **Community** and **Pro**: Advanced is a commercial package (support, onboarding, specific terms) on top of Pro, not a separate build.

### 1.1 Pro pricing

| | Monthly | Annual |
|---|---|---|
| Base | 69 € / month | 759 € / year |
| Per user | 5.99 € per user per month | 65.89 € per user per year |
| Minimum | 5 users | 5 users |

- **Users** are the billing unit: the active internal accounts of the MSP (§2.5). Client portal contacts are not users and are not billed.
- **RMM endpoints are unlimited** in Pro, whatever their operating system.
- **One key runs on 2 instances** (production + test) by default; the license server refuses more (`instance_limit`).
- Public prices: [veritas-msp.com](https://veritas-msp.com/#pricing).

---

## 2. Community scope

### 2.1 User modules (sidebar)

| UI module | Technical key | Community | Pro |
|-----------|---------------|:---------:|:---:|
| Home | `Home` | ✅ (light, §2.6) | ✅ |
| Companies | `Contrat` | ✅ | ✅ |
| Contacts | `Contact` | ✅ | ✅ |
| Support (ticketing) | `Ticket` | ✅ (§2.2) | ✅ |
| Supervision center & assets (equipment, RMM endpoints, alerts) | `Hardware` | ✅ (no data from Pro integrations) | ✅ |
| Inventory | `EquipmentInventory` | ✅ | ✅ |
| Cybersecurity (antivirus, antispam, backups, Windows patches and CVEs) | `Cybersecurite` | ✅ (no Pro integration sync) | ✅ |
| Cloud & services (domains, SSL, licences) | `Service` | ✅ except the Microsoft 365 tab | ✅ |
| Knowledge base | `KnowledgeBase` | ✅ | ✅ |
| Professional services & deployments | `TicketSales` | ❌ | ✅ |
| Scheduling | `Planning` | ❌ | ✅ |
| Projects | `Projects` | ❌ | ✅ |
| Microsoft 365 MFA campaigns | `Campaigns` | ❌ | ✅ |
| Reports | `Rapport`, `Report` | ❌ | ✅ |
| Dashboard (KPIs) | `Dashboard` | ❌ | ✅ |
| Documents hub | `DocumentsHub` | ❌ | ✅ |
| Microsoft 365 tenant page, legacy monitoring page | `TenantDetail`, `MonitoringDetail` | ❌ | ✅ |

Source: `COMMUNITY_SIDEBAR_KEYS` and `PRO_ONLY_DOC_TYPES` in `veritas/frontend/src/config/edition.js`. A Pro-only page opens a "Veritas Pro" presentation page in Community.

### 2.2 Community ticketing

- **Included:** **Support** tickets (`incident`, `demande`) without a count limit: views, intake forms, categories, assignment, comments, attachments, statuses, priorities, client portal tickets, knowledge-base suggestions, AI with your own key.
- **Included:** mail collection (IMAP, Microsoft 365, Gmail) with ingestion rules, quarantine and sender block / allow lists.
- **Limited:** 3 comment templates and 3 macros (§2.5).
- **Excluded (Pro):** professional services & deployment tickets (`TicketSales`), SLA (no calculation, no deadline, no SLA column), support credits, scheduling events linked to tickets, and the mail rule action "create a professional services ticket" (the collector ignores the message in Community).

### 2.3 Community company record

- **Included:** identity, contact details, up to 3 sites, linked contacts, contract, notes, support ticket history, equipment and infrastructure map, antivirus / antispam / domains / SSL certificates / licences, RMM endpoints, PDF company report.
- **Excluded (Pro):** client files, monitoring documents, credential vault, projects, MFA campaigns, contract module options, SLA and credits, professional services, and the panels of Pro integrations (Microsoft 365, Checkmk mapping and metrics, HYCU, UniFi, Proxmox, Hyper-V / AWS / Azure).

### 2.4 Community administration

| Admin section | Community | Pro |
|---------------|:---------:|:---:|
| General settings (language, timezone, appearance) | ✅ | ✅ |
| Users | ✅ (5 max) | ✅ (subscribed count) |
| Profiles & permissions | ⚠️ fixed profiles: no new profile, no access-right or matrix change | ✅ |
| Teams & scheduling settings | ❌ | ✅ |
| Companies, client portal | ✅ (portal: 3 accounts max) | ✅ |
| Company record configuration (contract modules) | ❌ | ✅ |
| Tickets (workflow, forms, macros, templates) | ✅ (3 macros, 3 templates) | ✅ |
| Professional services settings, SLA, support credits | ❌ | ✅ |
| SMTP, email templates, mail collection, notifications | ✅ | ✅ |
| RMM | ✅ (25 endpoints max, no custom collectors, no per-token settings) | ✅ (unlimited) |
| Supervision alert rules, notification sounds | ❌ | ✅ |
| Integrations | ✅ catalog; only the free integrations of §2.7 can be set up | ✅ |
| Login page branding, report templates & branding, home news feeds | ❌ | ✅ |
| Data import, equipment purge, server, maintenance mode, audit log, Pro license | ✅ | ✅ |
| Updates (Administration menu entry) | ❌ menu entry locked; `/api/updater` itself is not edition-gated | ✅ |

Source: `COMMUNITY_ADMIN_KEYS` in `veritas/frontend/src/config/edition.js`.

### 2.5 Quantitative limits

| Resource | Community | Pro | Error code (HTTP `403`) |
|----------|-----------|-----|-------------------------|
| **Users** (`v_b_users`, active, `role <> 'client'`) | **5** | Subscribed count (5 minimum) | `COMMUNITY_AGENT_LIMIT` / `PRO_AGENT_LIMIT` |
| **Client portal accounts** (`role = 'client'`, active) | **3** | Unlimited | `COMMUNITY_CLIENT_PORTAL_LIMIT` |
| **Companies** (`v_b_clients`) | **100** | Unlimited | `COMMUNITY_CLIENT_LIMIT` |
| **Contacts** (`v_b_contacts`) | **300** | Unlimited | `COMMUNITY_CONTACT_LIMIT` |
| **RMM agents** (`v_b_rmm_agents`, active, every OS) | **25** | Unlimited | `COMMUNITY_RMM_AGENT_LIMIT` |
| **Sites per company** | **3** | Unlimited | `COMMUNITY_SITES_LIMIT` |
| **Ticket comment templates** | **3** | Unlimited | `COMMUNITY_TICKET_TEMPLATES_LIMIT` |
| **Ticket macros** | **3** | Unlimited | `COMMUNITY_TICKET_MACROS_LIMIT` |
| **Profiles & permissions** | Not customizable | Customizable | `COMMUNITY_PROFILE_LIMIT`, `COMMUNITY_PROFILE_ACCESS`, `COMMUNITY_LOCK` |
| **Custom RMM collectors** | Blocked (dropped from saved settings) | Allowed | n/a |
| **Support tickets** | Unlimited | Unlimited | n/a |

**"User" definition:** any active internal account of the provider (administrator, supervisor, technician, sales…), excluding contacts with client portal access. The code calls them "MSP agents" (`mspAgents`, `assertMspAgentLimit` in `veritas/backend/utils/platform/communityLimits.js`); the interface says "users".

**Behavior at limit:** HTTP `403` on create or reactivation beyond the cap (companies, contacts, portal accounts, users, RMM enrollment) or on saving beyond the cap (sites, templates, macros), with the error code above. In Pro, the user cap is the `agentCount` of the subscription returned by the license server.

Limits: `COMMUNITY_LIMITS` in `veritas/backend/utils/platform/edition.js`.

### 2.6 Community home

| Block | Community | Pro |
|-------|:---------:|:---:|
| **My tickets** | ✅ | ✅ |
| **News** (default feeds, read-only) | ✅ | ✅ |
| **Light KPIs** (`/api/stats/home-dashboard`, reduced payload) | ✅ | ✅ |
| Professional services, scheduling and supervision blocks | ❌ | ✅ |
| Full home KPIs (`/api/stats/home-kpis`), dashboard, KPI hub, scheduled reports | ❌ | ✅ |

**News feed administration** (sources, languages) is **Pro only**. In Community, built-in default feeds are read-only.

**SLA** is **excluded** from Community: no deadline calculation and no SLA display on tickets (`enrichTicketRowsWithSla` in `routes/tickets/tickets.js`), and Administration › SLA is locked. `/api/sla-settings` itself is not edition-gated.

### 2.7 Integrations

| Integration | Community | Pro |
|-------------|:---------:|:---:|
| AI (OpenAI, Anthropic, Mammouth, your own key) | ✅ | ✅ |
| Bitdefender GravityZone | ✅ | ✅ |
| Mailinblack | ✅ | ✅ |
| OVHcloud (domains) | ✅ | ✅ |
| Checkmk | ❌ | ✅ |
| UniFi | ❌ | ✅ |
| Proxmox VE | ❌ | ✅ |
| Hyper-V, AWS, Azure (virtualization, cloud backups) | ❌ | ✅ |
| HYCU | ❌ | ✅ |
| Microsoft 365 tenants (Graph, Partner Center) | ❌ | ✅ |
| WhatsApp Business | ❌ | ✅ |

Mail collection and notification webhooks (Microsoft Teams, HTTP) are core features, not integrations: they stay in Community.

In Community, a Pro integration is locked in the UI (Veritas Pro badge, no API calls), its routes answer `403 PRO_FEATURE_REQUIRED`, its background syncs skip without logging, and its inbound webhooks (Checkmk notifications, WhatsApp) are refused with the same `403`. All integration routes and their gate are declared in one table: `veritas/backend/routes/integrations/integrationMounts.js`.

---

## 3. Repositories

| Path / repo | OSS visibility | Role | Edition |
|-------------|----------------|------|---------|
| `veritas` (this monorepo) | Public | Docs, Docker Compose, `veritas/backend`, `veritas/frontend`, RMM agent sources | Community (AGPL) + Pro gates |
| `veritas/backend` | Public (in monorepo) | API, PostgreSQL database, migrations | Community (AGPL) + Pro gates |
| `veritas/frontend` | Public (in monorepo) | React UI | Community (AGPL) + Pro gates |
| `veritas-agent` | Public (separate) | Optional standalone Windows agent packaging | Community (25 endpoints max) / Pro (unlimited) |
| `veritas-pro` (future) | Private | Pro modules and routes | Pro |
| `veritas-website` | Public or private | Marketing / pricing site | n/a |
| `veritas-billing` | Private | License / subscription API | n/a |

**RMM agent:** only the **Windows** agent is delivered. The Linux and macOS agents are in preparation: their sources are in `veritas/RMM/Agents`, but they are neither released nor tested on real machines.

**GitHub organization:** [`veritas-msp`](https://github.com/veritas-msp)

Clone this monorepo once. Sibling product repos (`veritas-website`, `veritas-billing`, `veritas-agent`) stay outside the tree (listed in `.gitignore`).

---

## 4. License & trademark

### 4.1 Community code license

- **Choice: AGPL-3.0** on this monorepo (`veritas/backend`, `veritas/frontend`, docs, and Compose files).
- **Rationale:** prevent a third party from repackaging Veritas as a competing SaaS without publishing modifications.
- **Status:** README + `EDITIONS.md`. Site legal pages: `legal.html`, `privacy.html`, `terms.html`.

### 4.2 Pro license

- Proprietary commercial license, distinct from AGPL.
- License key `VRT-PRO-XXXX-XXXX-XXXX-XXXX`, entered in **Administration → Pro License** (or `VERITAS_LICENSE_KEY`), validated against the license server through signed leases. One key = 2 instances (production + test) by default.

### 4.3 Trademark

- The name **Veritas**, logo, and visual identity remain the publisher's property.
- Community forks may not use the brand for a competing product without clear differentiation.
- Trademark registration recommended before a wide public announcement.

---

## 5. API matrix (backend)

Legend: ✅ accessible · ⚠️ partial · ❌ blocked (`403 PRO_FEATURE_REQUIRED`). Line numbers refer to `veritas/backend`.

### 5.1 Allowed routes (Community)

| Prefix | Usage |
|--------|--------|
| `/api/auth` | Login, MFA, password reset |
| `/api/users` | ⚠️ Users (5 max) |
| `/api/profiles`, `/api/permissions` | ⚠️ Read; profile labels only (no new profile, no rights change) |
| `/api/user-settings` | User preferences |
| `/api/clients`, `/api/clients-general` | ⚠️ Companies (100 max, 3 sites each); campaigns and legacy infra sub-routes are Pro (§5.2) |
| `/api/clients/modules`, `/api/material-types`, `/api/equipment-families`, `/api/equipment`, `/api/equipment-files` | Equipment and hardware families |
| `/api/contacts` | ⚠️ Contacts (300 max) |
| `/api/tickets` | ⚠️ Support tickets only (unlimited), 3 templates, 3 macros, no SLA |
| `/api/client-portal`, `/api/client-portal-users` | ⚠️ Client portal (3 accounts max, no projects) |
| `/api/rmm` (and legacy `/rmm`) | ⚠️ RMM (25 endpoints max, custom collectors dropped) |
| `/api/supervision/*`, `/api/equipment-monitoring-alerts` | ⚠️ Supervision center (no Checkmk refresh, §5.2) |
| `/api/patches` | Windows vulnerabilities and patch deployments (RMM endpoints only, so 25 max) |
| `/api/audit-log` | Audit log |
| `/api/knowledge*`, `/api/public/knowledge` | Knowledge base |
| `/api/inbound`, `/api/mail-filter` | Mail collection, inbound webhooks, quarantine and sender lists |
| `/api/ai`, `/api/bitdefender`, `/api/client-bitdefender`, `/api/mailinblack`, `/api/client-mailinblack`, `/api/ovh` | Free integrations (§2.7) |
| `/api/settings`, `/api/general-settings` | Basic settings |
| `/api/stats` | ⚠️ Light home KPIs (§2.6) |
| `/api/tech-news` | ⚠️ Read-only (default feeds, no admin config) |
| `/api/sla-settings` | Not gated, but SLA is not computed in Community |
| `/api/setup`, `/api/edition`, `/api/license`, `/api/maintenance`, `/api/updater` | Platform |
| `/api` (support report) | Bug report |

### 5.2 Blocked routes (Pro only)

**Whole prefixes** (`server.js`, `requireProAuth`):

| Prefix | Module | Where |
|--------|--------|-------|
| `/api/teams` (and legacy `/teams`) | Teams | `server.js:325`, `server.js:425` |
| `/api/monitoring-documents`, `/api/client-files` | Documents | `server.js:335-336` |
| `/api/vault-secrets` | Credential vault | `server.js:337` |
| `/api/report-templates` | Report templates | `server.js:353` |
| `/api/sales-work-time` | Professional services work time | `server.js:355` |
| `/api/contract-module-options` | Contract options | `server.js:356` |
| `/api/planning-event-types`, `/api/events`, `/api/planning-tours` | Scheduling | `server.js:357`, `server.js:364-365` |
| `/api/email` | Email reports | `server.js:363` |

**Integrations** (`routes/integrations/integrationMounts.js`, mounted at `server.js:384`):

| Prefix | Gate | Where |
|--------|------|-------|
| `/api/checkmk` (including `POST /api/checkmk/webhook`) | `requirePro`: refused with or without a session | `integrationMounts.js:24` |
| `/api/whatsapp` (including the Meta webhook) | `requirePro` | `integrationMounts.js:25` |
| `/api/hycu` | `requireProAuth` | `integrationMounts.js:26` |
| `/api/proxmox`, `/api/virt` (Hyper-V, AWS, Azure) | `requireProAuth` | `integrationMounts.js:27-28` |
| `/api/unifi`, `/api/client-unifi` | `requireProAuth` | `integrationMounts.js:29-30` |
| `/api/office365`, `/api/client-office365`, `/api/partner-center` | `requireProAuth` | `integrationMounts.js:31-33` |

**Inside allowed routers:**

| Route | Module | Where |
|-------|--------|-------|
| `/api/clients/all-campaigns`, `/api/clients/:id/campaigns`, `/api/clients/campaigns/*` | MFA campaigns | `routes/clients/campaign.js:81` |
| `/api/clients/:id/modules`, `logs`, `antivirus`, `antispam/*`, `custom-equipment`, `/api/clients/equipment-counts` | Legacy infra endpoints | `middleware/clientInfraRoutes.js` |
| `/api/projects` | Projects | `routes/projects/projects.js:50` |
| `/api/tickets/sales-forms`, `/api/tickets/sales-categories` | Professional services | `routes/tickets/tickets.js:4187-4189` |
| Professional services tickets (read, write, trash) | Professional services | `utils/tickets/ticketEditionGuard.js` |
| `/api/stats/analytics-dashboard*`, `/api/stats/kpi-hub`, `/api/stats/home-kpis` | Dashboard, scheduled reports | `routes/reporting/stats.js:1261-1513` |
| `/api/tech-news` feed administration | News feeds | `routes/techNews/techNews.js` |
| `/api/login-branding`, `/api/report-branding` (admin read and write) | Branding | `routes/config/loginBranding.js`, `routes/config/reportBranding.js` |
| `/api/rmm/settings/tokens*` | Per-token RMM settings | `routes/rmm/rmm.js:923-1017` |
| `POST /api/supervision/alerts/:id/refresh` | Re-reads an alert from Checkmk | `routes/supervision/alerts.js:327` |
| Profile creation, access rights, permission matrix | Customization | `routes/auth/profiles.js`, `routes/config/permissions.js` |

### 5.3 Background jobs in Community

Started in `server.js` in both editions; each Pro job checks the edition on every run and skips silently in Community, so a license that becomes valid starts them without a restart:

| Job | Community | Where |
|-----|-----------|-------|
| Checkmk fleet sync (monitoring alert poller) | Skipped | `services/supervision/monitoringAlertPoller.js:30` |
| Checkmk refresh when a company is unmuted | Skipped (the alert scan still runs) | `services/supervision/clientMonitoringRefresh.js:25` |
| Proxmox sync | Skipped | `services/integrations/proxmoxSyncPoller.js:32` |
| Hyper-V / AWS / Azure sync | Skipped | `services/integrations/virtSyncPoller.js:32` |
| Microsoft 365 MFA campaigns | Skipped | `services/integrations/mfaCampaignPoller.js:61` |
| Scheduled KPI reports by email | Skipped | `services/reporting/kpiReportPoller.js:26` |
| Integration alerts: UniFi, HYCU | Skipped (`proOnly` sources) | `services/supervision/integrationAlertsPoller.js:84` |
| Integration alerts: Bitdefender, Mailinblack, OVHcloud | Runs | `services/supervision/integrationAlertsPoller.js` |
| Mail collectors | Runs (professional services action ignored) | `services/mail/mailCollectorPoller.js` |
| Due-soon notifications, database backups | Runs | `services/notifications/notificationSoonPoller.js`, `services/platform/backupScheduler.ts` |
| Patch deployments (every minute) and Windows CVE catalog sync (daily) | Runs | `services/patches/patchManagementPoller.js` |
| Audit log upkeep (purge past the retention, triggers on new tables, every 6 h) | Runs | `services/platform/auditLog.ts` |
| Pro license check | Runs (every 15 min, `LICENSE_REFRESH_MS`; a minute after a check the license server did not answer) | `server.js`, `utils/platform/proLicense.js` |

---

## 6. Community user profiles

Community ships fixed profiles: an administrator can rename a profile, but cannot create one or change access rights and the permission matrix (`403` with `COMMUNITY_PROFILE_LIMIT`, `COMMUNITY_PROFILE_ACCESS` or `COMMUNITY_LOCK`).

Pro module flags (`planning_enabled`, `dashboard_enabled`, etc.) are ignored in Community: the UI only keeps the Community modules of §2.1 (`filterAccessForEdition` in `veritas/frontend/src/config/edition.js`). Historical migration: `20260720_community_profiles_defaults.sql`.

---

## 7. Environment variables

```env
# backend/.env
VERITAS_EDITION=community   # "pro" without a key = local Pro bypass, only when NODE_ENV is not production
# VERITAS_LICENSE_KEY=VRT-PRO-XXXX-XXXX-XXXX-XXXX

# frontend/.env
REACT_APP_VERITAS_EDITION=community
```

The edition is **Pro only when a license is valid** (`isPro()` = valid license cache in `utils/platform/proLicense.js`). `REACT_APP_VERITAS_EDITION` only sets the initial UI value: `useVeritasEdition` then follows `GET /api/edition`.

### Phase 2 checklist

- [x] `utils/platform/edition.js`: `isCommunity()` / `isPro()`, `COMMUNITY_LIMITS`, `/api/edition` payload
- [x] `middleware/edition.js`: `requirePro` (403 + `PRO_FEATURE_REQUIRED`) and `requireProAuth` (JWT + Pro)
- [x] `GET /api/edition`: public endpoint
- [x] Pro mounts in `server.js` and `routes/integrations/integrationMounts.js`: §5.2 prefixes protected by `requirePro*`
- [x] Pro jobs §5.3: edition checked on every run
- [x] `.env.example` backend + frontend
- [x] `/setup` wizard: writes `VERITAS_EDITION` + `REACT_APP_VERITAS_EDITION` (default `community`)
- [x] Frontend `useVeritasEdition`: source of truth = backend API
- [x] Startup log: edition displayed in console
- [x] Commercial license key: Phase 5b (billing validation + admin UI)

### Switch to Pro in development

1. **Backend:** in `veritas/backend/.env`, set `VERITAS_EDITION=pro` with no `VERITAS_LICENSE_KEY`, then restart (bypass refused when `NODE_ENV=production`).
2. **Frontend:** in `veritas/frontend/.env`, set `REACT_APP_VERITAS_EDITION=pro`, then restart (variable read by Vite at startup and build time).
3. Verify: `GET http://localhost:3001/api/edition` should return `{ "edition": "pro", "limits": null, "license": { "devBypass": true, ... } }`.

> In **production**, Pro edition requires a `VRT-PRO-…` key validated against `veritas-billing` (see §7quinquies).

Expected behavior:

- `community` → active gating (routes, jobs, UI, limits).
- `pro` → valid license (or dev bypass `VERITAS_EDITION=pro` + `NODE_ENV≠production` without key).
- Missing variable → **`community`** by default for public OSS builds.

---

## 7bis. Community gating (Phase 3)

### Phase 3 checklist

- [x] `utils/platform/communityLimits.js`: user, portal, company, contact, RMM, site, template and macro quotas + `COMMUNITY_*` codes
- [x] `utils/tickets/ticketEditionGuard.js`: exclude professional services / deployment tickets
- [x] Limit routes: `users`, `clients`, `contacts`, `rmm`, ticket automation (create / reactivate / save)
- [x] SLA disabled: no SLA enrichment in Community (`routes/tickets/tickets.js`)
- [x] `GET /api/stats/home-kpis` → `403` in Community; lightweight `home-dashboard` (§2.6)
- [x] Frontend sidebar / admin: `config/edition.js`, `useVeritasEdition`, `AdminPanel`, `AdminTickets`
- [x] Community home: essential KPIs + quick links to Companies / Contacts / Support
- [x] Company record: SLA, credits, professional services and Pro integration panels hidden or locked
- [x] Contact record: SLA, professional services, events hidden; company form without SLA
- [x] Tickets UI: SLA column hidden (`TicketPage`, `TicketDetailPage`)
- [x] Pro integrations locked on the server (`integrationMounts.js`) and their jobs skipped (§5.3)
- [x] API errors: limit messages surfaced in the user's language (`utils/apiErrors.js`, `users`, `rmm`)

### Testing in Community

1. **Backend:** leave `VERITAS_LICENSE_KEY` empty and `VERITAS_EDITION=community` in `veritas/backend/.env`, then restart.
2. **Frontend:** set `REACT_APP_VERITAS_EDITION=community` in `veritas/frontend/.env`, then restart.
3. Automated checks: `npm run check` from `veritas/` (the backend tests run as Community; `tests/integrationEdition.test.ts` covers the integration gates).
4. Manual walkthrough: sidebar (§2.1), admin (locked sections), Pro integrations locked, ticket without SLA.

---

## 7ter. Docker install (Phase 4)

### Phase 4 checklist

- [x] `docker-compose.yml`: Postgres 15, backend, frontend (Community by default)
- [x] `.env.docker.example`: secrets, edition, same-origin URLs
- [x] `veritas/backend/Dockerfile`: Node 24 Alpine, healthcheck `/health/live`
- [x] `veritas/frontend/Dockerfile`: Vite build + nginx
- [x] `veritas/frontend/nginx.conf`: proxy `/api` and `/uploads` → backend
- [x] Persistent volumes: `veritas-db`, `veritas-uploads`
- [x] `/setup` wizard: migrations + admin (pre-configured env in Docker)
- [x] `README.md`: Docker quick start + local dev

### Docker quick start

```powershell
Copy-Item .env.docker.example .env
docker compose up -d --build
# then: http://localhost:3000/setup then /login
```

---

## 7quater. Legal & website (Phase 5)

### Phase 5 checklist

- [x] README on the monorepo
- [x] Marketing site: `#pricing` section (Community / Pro / Advanced)
- [x] `veritas-website/legal.html` + `privacy.html` + `terms.html`: legal & GDPR pages
- [x] Site footer: legal links + GitHub
- [ ] Trademark registration (optional before OSS)
- [ ] Pro EULA legal review by attorney (before sale)

---

## 7quinquies. Pro license activation (Phase 5b)

Flow: **Stripe checkout** → key `VRT-PRO-XXXX-XXXX-XXXX-XXXX` (billing) → **Administration → Pro License** (self-hosted instance) → periodic billing validation.

### Phase 5b checklist

- [x] `veritas-billing`: license validation with signed leases
- [x] `veritas/backend/constants/billing.js`: billing URL via env (`VERITAS_BILLING_*`)
- [x] `veritas/backend/utils/platform/proLicense.js`: cache, refresh, dev bypass
- [x] `veritas/backend/routes/config/license.js`: `GET/POST /api/license`, `POST /api/license/refresh` (admin JWT)
- [x] `GET /api/edition`: `license` field (public status, no full key)
- [x] License checked every 15 minutes in the background (`LICENSE_REFRESH_MS`, retried after a minute when the license server does not answer); requests read the cached answer and never wait for it once the instance has one. Re-checked at once by **Recheck** and when Administration → Pro License opens (answer over a minute old), and before a user is refused over the subscribed count (answer over 30 s old)
- [x] `veritas/frontend`: admin **Pro License** tab (visible in Community)
- [x] `.env.example` backend: `VERITAS_LICENSE_KEY`; billing URL and public key embedded in `constants/billing.js` and `constants/licenseTrust.js`
- [x] Marketing site: success page hint (Administration → Pro License)
- [x] Billing super-admin `/admin`: key & customer management
- [x] Pro user limit per subscription (`agentCount`)
- [x] 2 instances per key by default (production + test)
- [x] Revocation applied within 15 minutes (`LICENSE_REFRESH_MS`; `0` re-checks on every Pro request)

### Production configuration

| Service | Variables |
|---------|-----------|
| **veritas-billing** | `BILLING_LICENSE_SIGNING_KEY` (Ed25519 private key; its public key is pinned in `veritas/backend/constants/licenseTrust.js`) |
| **veritas/backend** | `VERITAS_LICENSE_KEY` only (client key, Administration → Pro License). No shared secret: every instance reaches the license server and verifies its signed leases. |

Billing statuses considered **active**: `active`, `trialing`, `past_due`. Admin revocation: `suspended`, `revoked`, `banned`.

### License super-admin (Veritas MSP)

- UI: `https://billing.veritas-msp.com/admin` (local: `http://localhost:3002/admin`)
- Secret: `BILLING_ADMIN_SECRET` in `veritas-billing/.env`
- Actions: list, change status / users, suspend, revoke, ban, key rotation, delete
- **Revocation**: effect on client instances within 15 minutes (`LICENSE_REFRESH_MS`, default 900000), at once if the customer clicks **Recheck** in Administration → Pro License
- **Pro user limit**: subscription `agentCount` applied when a user is created or reactivated

---

## 8. Phase 0 checklist

- [x] Community scope defined (§2)
- [x] Community quantitative limits documented (§2.5)
- [x] UI / admin / API module matrix
- [x] AGPL-3.0 license choice
- [x] Repo structure and GitHub org (`veritas-msp`)
- [x] Trademark policy documented in product decisions
- [x] Product decisions finalized (SLA, home, Pro pricing)
- [x] GitHub organization [`veritas-msp`](https://github.com/veritas-msp) created
- [ ] Trademark registration (optional before OSS)
- [ ] Pro commercial license legal validation (before sale)

---

## 9. Next phases

| Phase | Goal | Status |
|-------|------|--------|
| **1. Audit** | Secrets, git history, sensitive surface | ✅ |
| **2. Edition flag** | `isPro()` from the license, `requirePro` middleware | ✅ |
| **3. Gating** | Profiles, Community quotas, routes, jobs, lightweight UI | ✅ |
| **4. Install** | Docker Compose, README, quick start | ✅ |
| **5. Legal** | README, site pricing, legal pages | ✅ |
| **6. Publication** | Public `veritas-msp/veritas` monorepo | 🔄 in progress |

### Phase 6 checklist

- [x] Quick wins: `veritas-msp.com`, gitignore secrets, `install.conf` out of git
- [x] Remotes → `veritas-msp/*` (monorepo, website, agent)
- [x] GitHub push + `veritas-msp/veritas` monorepo created
- [ ] `veritas-billing`: separate **private** repo (outside AGPL publication)
- [ ] Linux and macOS RMM agents: release and test on real machines

---

## 10. Finalized decisions

| Topic | Decision |
|-------|----------|
| **SLA** | **Excluded from Community.** No basic or advanced SLA (config, calculation, deadline display). |
| **Home** | **Community minimum:** my tickets + news (default feeds) + a few essential KPIs (§2.6). |
| **Billing unit** | **Users** (active internal accounts), 5 minimum in Pro. RMM endpoints are unlimited in Pro. |
| **Integrations** | AI, Bitdefender, Mailinblack and OVHcloud free; the others Pro (§2.7), enforced on the server. |
| **Instances** | 2 per Pro key (production + test) by default. |
| **Pro pricing** | §1.1, public on [veritas-msp.com](https://veritas-msp.com/#pricing); Advanced on quote. |
