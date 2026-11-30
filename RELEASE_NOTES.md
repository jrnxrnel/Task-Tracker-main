# Release Notes

## v2.1.0 — Version and Release Management (2026-11-30)

**Status:** Published  
**Git tag:** `v2.1.0`  
**Last stable version:** `v2.0.0`

This release separates deployment from release. Deploying code installs a build;
publishing a release makes that version officially available. No production
deployment is performed automatically by this repository.

### New features
- Current application version, deployed commit, release date, and last stable version are visible in the sidebar, About page, and Releases page.
- Release History page records every version with title, date, description, features, bug fixes, improvements, and status.
- Administrator-only controls for publishing, archiving, marking a release stable, and toggling feature flags.
- Rollback planner with confirmation dialog and a permanent audit entry.

### Bug fixes
- Removed the hard-coded `v2.0` labels from the UI.
- `/health` now reports the running version.

### Improvements
- `version.json` is the single source of truth; `npm run version:bump -- <version> "<title>"` keeps all manifests synchronized.
- All database changes are additive and safe for existing data.
- `.env.example` contains placeholders only.

### Known limitations
- The rollback planner does **not** execute a Git checkout, Render redeploy, or database restore. Those operations remain manual and require administrator approval.
- Administrator controls require the `ADMIN_TOKEN` environment variable. Without it, all admin API routes return `503`.
- The browser keeps the admin token in `sessionStorage` for the current tab only; use a dedicated browser profile on shared machines.

## v2.0.0 — Stable v2 Dashboard (2026-11-29)

**Status:** Archived  
**Git tag:** `v2.0.0`

- Stable task dashboard with completion, statistics, and search.
- Backward-compatible `completed` column migration.
- Render build and database SSL fixes.

## v1.0.0 — Initial Task Tracker (2026-11-27)

**Status:** Archived  
**Git tag:** `v1.0.0`

- Initial React, Express, and PostgreSQL implementation with task CRUD.
