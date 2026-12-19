<p align="center">
  <img src="./docs/assets/veritas-banner.png" alt="Veritas, open source MSP platform" width="720">
</p>

<p align="center">
  <strong>The open-source, self-hosted platform for MSPs: ticketing, monitoring, Windows RMM, client portal and reports in one app.</strong><br>
  Whatever your clients' hypervisor, backup, antivirus or anti-spam, every alert lands in one queue, tied to the right client.
</p>

<p align="center">
  <a href="https://veritas-msp.com">Website</a> ·
  <a href="https://veritas-msp.com/#pricing">Pricing</a> ·
  <a href="./EDITIONS.md">Editions</a> ·
  <a href="https://github.com/veritas-msp">GitHub Organization</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-AGPL%20v3-blue.svg" alt="License: AGPL v3">
  <img src="https://img.shields.io/badge/Deployment-self--hosted-2ea44f" alt="Self-hosted">
  <img src="https://img.shields.io/badge/RMM-Windows-14b8a6" alt="RMM agent: Windows">
  <img src="https://img.shields.io/badge/Open%20Core-Community%20%2B%20Pro-6366f1" alt="Open Core">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/supervision-queue.webp">
    <img src="./docs/assets/screens/light/supervision-queue.webp" alt="Veritas monitoring center: alerts from every tool and every client in one queue" width="900">
  </picture>
</p>

---

## Quick start

```bash
git clone https://github.com/veritas-msp/veritas.git && cd veritas
cp .env.docker.example .env
docker compose up -d --build
```

Then open **http://SERVER_IP:3000/setup**: the wizard configures the secrets and the database. More options in [Deploy with Docker](#deploy-with-docker).

## Why Veritas

- **One database for everything.** A ticket knows its client, its device and its alert; the client follows it in their own portal.
- **Vendor-neutral.** Native connectors, Checkmk for anything it monitors, email and webhooks for every other tool, and the Veritas RMM agent. The brands below are examples.
- **Self-hosted.** Your data and your clients' data stay on your server: Docker Compose, a setup wizard, updates from the web UI.
- **Free to start.** The Community edition (AGPL-3.0) is usable on its own; Pro is 69 € per month + 5.99 € per user (5 minimum, so from 98.95 € per month), with the first month free.

## Overview

**Veritas** is built by an MSP, for MSPs. Companies, contacts, support tickets, monitoring, the RMM agent, the client portal and reports share one database that runs on your own infrastructure, instead of five tools that don't talk to each other.

The Community edition is free (AGPL-3.0) and usable on its own. Features marked **Pro** need a [Veritas Pro](https://veritas-msp.com/#pricing) key; see [Editions](#editions).

### Support & ticketing

- Ticket views (public or private), intake forms, ITIL categories, macros, templates and a solution catalog
- Mentions, watchers, reminders, ticket split and side conversations with vendors
- Client sign-off on the fix and a 1-to-5-star satisfaction rating
- SLAs and support credits tracked in real time **(Pro)**
- Email-to-ticket from IMAP, Microsoft 365 or Gmail, with quarantine and sender blocking (creating a billable service ticket from an email is **Pro**)
- Knowledge-base articles suggested while you work on a ticket
- Optional AI with your own key (OpenAI, Anthropic, Mammouth): priority, suggested reply, runbook **(Pro)**

### Monitoring center

- One alert queue for every source, with the origin of each alert
- Alert rules by device family and by source, maintenance windows, follow-ups and history
- Create a pre-filled ticket or project from an alert; related incidents grouped together
- TV mode for the team screen, "alert resolved" notices, priority clients banner
- Sources: the Veritas RMM agent, Bitdefender, Mailinblack and OVHcloud, plus Checkmk, Proxmox VE, UniFi, Hyper-V, AWS, Azure, Microsoft 365 and backup jobs (HYCU, AWS Backup, Azure Backup) **(Pro integrations)**

### RMM agent

Delivered for **Windows** 10/11 and Server 2016+ (MSI). The **Linux** (x64/ARM64) and **macOS** (13+) agents share the same .NET core but are **in preparation**: written, not yet released or tested on real machines.

- Inventory: hardware, software, services, pending OS updates, Defender, firewall, BitLocker
- CPU, RAM, disk and temperature metrics with a health score, configurable retention
- Remote actions: scripts (PowerShell, cmd) and a shared script library, reboot, services, processes
- Windows updates (security only, all, or the exact updates picked) and software installs with winget
- Windows vulnerabilities (Cybersecurity › Patches): each endpoint's build and revision compared with Microsoft's monthly security bulletins and the CISA Known Exploited Vulnerabilities catalog, synced daily; missing, critical and exploited CVEs per endpoint, builds no longer supported
- Patch deployments: security, all or specific KBs, now or scheduled, pilot group that stops on failure, wait for offline machines, reboot policy **(Pro)**
- Every action is logged with its author on the equipment record
- Deployed with an MSI (GPO, Intune); remote updates are SHA-256 verified
- Community: 25 endpoints; Pro: unlimited endpoints

Details: [veritas/RMM/Agents/README.md](./veritas/RMM/Agents/README.md).

### Companies, assets & cloud

- Multi-site companies with a map and CSV import, custom contracts, tags and notes
- Infrastructure map and impact analysis: see which services fail when a host goes down
- Hardware by family: servers, firewalls, switches, Wi-Fi, storage, UPS, VoIP, video surveillance, custom families
- Antivirus, antispam and backup dashboards, with Bitdefender GravityZone and Mailinblack connectors
- Microsoft 365 tenants through Graph: licenses, users, MFA, Secure Score, alerts **(Pro)**
- Domain renewals (OVHcloud) and SSL certificate monitoring
- Company report as a PDF, with an AI-written summary when AI is enabled **(Pro)**

### Client portal

- Branded per company, self sign-up through invitation links, MFA
- Tickets, assets, services, monitoring alerts (without internal notes), contract and knowledge base
- Projects **(Pro)**, document vault and encrypted credential sharing with limited views and duration **(Pro)**
- Public support form per company, with a captcha

### Services, projects & scheduling (Pro)

- Billable service tickets with tasks, time spent, breaks deducted, credit debit and a branded PDF report
- Projects with action plan, client updates, time and linked tickets
- Calendar with day, week, month and agenda views, custom event types
- Technician routes: optimized stop order on an OpenStreetMap map, route sheet sent to the technician

### Reports & KPIs (Pro)

- Asset and monitoring-status reports, custom templates with fields, photos, checklist and signature
- Support, assets, company and knowledge-base cockpits, AI briefing
- Scheduled PDF reports by email
- Microsoft 365 MFA adoption campaigns: diagnosis, targeted emails, PDF report

### Knowledge base

- Real-time collaborative editing, Markdown, collections, comments on a passage, history
- Shared with clients in the portal or through a public link

### Platform

- Docker Compose (PostgreSQL, Node.js backend, nginx frontend), setup wizard, installable web app
- Updates from the web UI, scheduled database backups with restore
- UI in English, French, German, Italian and Spanish; 9 themes in light and dark
- TOTP MFA, account lockout, CSRF protection, rate limiting
- Audit log: every create, change and delete with its author, origin and changed fields (secrets masked); search, filters, CSV export, retention set by the admin (1 year by default)
- Profiles with a permission matrix per page and action, teams **(Pro)**; Community ships fixed profiles
- Notifications to Microsoft Teams or any HTTP webhook; WhatsApp Business messages turned into tickets **(Pro)**

### Not available yet

SSO (SAML / OIDC) and remote desktop in the RMM agent. Mobile devices (iOS, Android, ChromeOS) are not covered by the agent: they need an MDM.

### Repository layout

| Component | Path |
|-----------|------|
| API & database | `veritas/backend` |
| Web UI | `veritas/frontend` |
| RMM agents (Windows; Linux and macOS in preparation) | `veritas/RMM/Agents` |

This repository is a monorepo: clone once, then run with Docker or from source.

## Screenshots

### Monitoring center

Each alert with its client, its device and the tool it came from; a ticket pre-filled from the alert in one click.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/supervision-detail.webp">
    <img src="./docs/assets/screens/light/supervision-detail.webp" alt="Alert detail in the Veritas monitoring center" width="900">
  </picture>
</p>

### Ticket workspace

Thread, linked device, side conversations and knowledge-base suggestions on one screen.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/ticket-detail.webp">
    <img src="./docs/assets/screens/light/ticket-detail.webp" alt="A Veritas ticket with its thread and linked device" width="900">
  </picture>
</p>

### Infrastructure map and impact analysis

Built from the client's assets: select a server and see what goes down with it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/infra-impact.webp">
    <img src="./docs/assets/screens/light/infra-impact.webp" alt="A client's infrastructure map with a server's impact" width="900">
  </picture>
</p>

### Client portal

Branded per client: tickets, assets, alerts and documents, without your internal notes.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/portal-home.webp">
    <img src="./docs/assets/screens/light/portal-home.webp" alt="The Veritas client portal home page" width="900">
  </picture>
</p>

### Reports

Fill it in on site, get it signed, send the PDF in your colours.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/report-final.webp">
    <img src="./docs/assets/screens/light/report-final.webp" alt="A finished, signed service report" width="900">
  </picture>
</p>

### KPI dashboards

Support, services, security and assets, filtered by period, client or technician, sent by email on a schedule.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/screens/dark/kpi-dashboard.webp">
    <img src="./docs/assets/screens/light/kpi-dashboard.webp" alt="The Veritas support KPI dashboard" width="900">
  </picture>
</p>

---

## Deploy with Docker

```bash
git clone https://github.com/veritas-msp/veritas.git
cd veritas
cp .env.docker.example .env
docker compose up -d --build
```

Then open **http://SERVER_IP:3000/setup** (secrets and database are configured in the wizard).

| Service | URL |
|---------|-----|
| Web UI | http://SERVER_IP:3000 |
| API | http://SERVER_IP:3001 |

Data is stored in Docker volumes `veritas-db` and `veritas-uploads`.

**Updating:** administrators can update from the web UI (account menu → **Update**). The `veritas-updater` container pulls the sources from GitHub and rebuilds/restarts the backend and frontend. It needs the Docker socket and the checkout mounted at the same path as on the host (set `VERITAS_HOST_DIR` in `.env` if you run `docker compose` from another folder). Servers installed before this menu existed need one last manual `git pull && docker compose up -d --build`.

If the frontend build runs out of memory on a small VPS, add 2–4 GB of swap, then rebuild:

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
docker compose build --no-cache veritas-frontend && docker compose up -d
```

## Development (from source)

Requires Node.js 24+, PostgreSQL 15+, npm, Git.

```bash
git clone https://github.com/veritas-msp/veritas.git
cd veritas/veritas
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run install:all
npm run dev
```

Open http://localhost:3000/setup

| Variable | File | Description |
|----------|------|-------------|
| `JWT_SECRET` / `ENCRYPTION_KEY` | `backend/.env` | App secrets |
| `DATABASE_URL` | `backend/.env` | Optional until `/setup` |
| `VERITAS_EDITION` | `backend/.env` | `community` or `pro` |
| `REACT_APP_API_BASE_URL` | `frontend/.env` | Default `http://localhost:3001` |
| `REACT_APP_VERITAS_EDITION` | `frontend/.env` | `community` or `pro` |

| Service | Port |
|---------|------|
| Frontend | 3000 |
| Backend | 3001 |
| PostgreSQL | 5432 |

## Production

Put a reverse proxy (nginx, Traefik, Caddy, …) in front of port 3000 for TLS. Set `ALLOWED_ORIGINS` and `FRONTEND_BASE_URL` in `.env` to your public URL.

## Editions

**Community** is free under AGPL-3.0, with these limits:

| Resource | Community | Pro |
|----------|-----------|-----|
| Users (technicians, admins, sales: active internal accounts) | 3 | As subscribed (5 minimum) |
| Companies | 50 | Unlimited |
| Sites per company | 3 | Unlimited |
| Contacts | 150 | Unlimited |
| Client portal accounts | 3 | Unlimited |
| RMM endpoints (every OS) | 25 | Unlimited |
| Ticket templates / macros | 3 / 3 | Unlimited |
| Profiles and permissions | Fixed | Customizable |
| Support tickets | Unlimited | Unlimited |

The Bitdefender, Mailinblack and OVHcloud integrations are free in Community.

**Pro** adds billable services and projects, scheduling and technician routes, SLAs and support credits, AI, Windows patch deployments, the company PDF report, the Microsoft 365, Checkmk, Proxmox, UniFi, Hyper-V, AWS, Azure, HYCU and WhatsApp integrations, reports and KPI dashboards, MFA campaigns, the document vault, custom profiles and permissions, and priority support.

**Pro pricing:** 69 € per month + 5.99 € per user per month (5 users minimum), or 759 € per year + 65.89 € per user per year. First month free. One key runs on 2 instances (production + test). **Advanced** is available on quote. Details on [veritas-msp.com](https://veritas-msp.com/#pricing).

Full scope and enforcement rules: [EDITIONS.md](./EDITIONS.md).

## License

[GNU Affero General Public License v3.0](./LICENSE)

<p align="center">
  <img src="./docs/assets/veritas-icon.png" alt="Veritas" width="48">
</p>
