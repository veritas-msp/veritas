# Contributing to Veritas

Thanks for helping improve Veritas. This monorepo holds the Community (AGPL) application code.

## Repository layout

```
veritas/
  backend/     # Node.js API
  frontend/    # React UI
  RMM/         # Windows agent sources
docker-compose.yml
```

Inside `backend/`, `routes/` holds the HTTP endpoints. `services/` and `utils/` are grouped by
domain: `ai`, `auth`, `clients`, `equipment`, `integrations`, `knowledge`, `mail`,
`notifications`, `platform` (settings, edition, license, setup, updates, backups), `portal`,
`reporting`, `rmm`, `schema` (database schema and migrations), `supervision`, `techNews` and
`tickets`. Generic helpers such as the logger stay at the root of `utils/`.

In `frontend/src/`, `components/` has one folder per page or area, while `api/` and `utils/` use
the same domain subfolders. Put a new file in the folder of its domain.

## Development setup

1. Install Node.js 24+ and PostgreSQL 15+.
2. From `veritas/`:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run install:all
npm run dev
```

3. Open http://localhost:3000/setup for the first-run wizard.

## Checks

Run from `veritas/` before opening a PR (CI runs the same steps):

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

## TypeScript

The code base is moving to TypeScript one module at a time. `.ts` / `.tsx` files are
type-checked strictly; `.js` files are still accepted but not checked.

- Write new modules in TypeScript, and convert a JavaScript module when you change it
  substantially.
- Backend: Node 24 runs `.ts` files directly (no build step), so use only syntax that
  can be erased — no `enum`, `namespace` or constructor parameter properties — use
  `import type` for types, and import with the `.ts` extension
  (`import { logger } from "../utils/logger.ts"`).
- Frontend: Vite compiles `.ts` / `.tsx`; imports stay extensionless.
- Shared request types live in `backend/types/`, frontend types in `frontend/src/types/`.

## Pull requests

- Keep changes focused; prefer small PRs.
- Match existing code style and naming.
- Do not commit `.env`, secrets, `node_modules`, builds, or upload content.
- Update docs when behavior or setup steps change.
- For Pro-only behavior, keep Community defaults safe (`VERITAS_EDITION=community`).

## License

By contributing, you agree that your contributions are licensed under the [AGPL-3.0](./LICENSE).
