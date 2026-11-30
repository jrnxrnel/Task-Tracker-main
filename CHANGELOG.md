# Changelog

All notable changes to Task Tracker are documented here. Versions follow
[Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`). The
centralized source of truth is [`version.json`](version.json).

## [2.1.0] - 2026-11-30

### Added
- Central semantic version configuration shared by the API, UI, and package manifests.
- `GET /api/version` and a version footer showing the deployed version and last stable version.
- Release History page with version, title, date, description, features, bug fixes, improvements, status, and Git tag.
- Additive PostgreSQL tables for releases, release audit events, and feature flags.
- Administrator-only API routes for creating drafts, publishing, archiving, marking stable, and toggling feature flags.
- Feature flags (`releaseNotes`, `versionBanner`) that let administrators control new feature visibility.
- Rollback planner that records intent and recovery instructions in the audit log without changing code, deployments, or data.
- Automated tests for version consistency, additive migrations, admin permissions, release workflow, and rollback planning.

### Changed
- Removed hard-coded `v2.0` labels from the sidebar and About page.
- Health endpoint now reports the running application version.
- `.env.example` now contains placeholders only; no credentials are stored in the repository.

### Data safety
- No existing table, column, task, or release record is dropped, rewritten, or deleted.
- All new schema statements use `CREATE TABLE IF NOT EXISTS` and `INSERT ... ON CONFLICT DO NOTHING`.

## [2.0.0] - 2026-11-29

### Added
- Dashboard with live task statistics and search/filter controls.
- Mark-as-done and undo actions backed by `PATCH /api/tasks/:id`.
- Render deployment configuration and backward-compatible `completed` column migration.

### Fixed
- Render build installs client dev dependencies.
- Database SSL configuration is explicit.

## [1.0.0] - 2026-11-27

### Added
- Initial React + Vite client, Express API, and PostgreSQL task storage.
- Deployment documentation and basic task CRUD.
