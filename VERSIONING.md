# Versioning and Release Workflow

## Version format

Task Tracker uses Semantic Versioning: `MAJOR.MINOR.PATCH`.

| Change | Example | Meaning |
| --- | --- | --- |
| Initial stable release | `v1.0.0` | First production-ready line |
| New backward-compatible feature | `v1.1.0` | Increment MINOR, reset PATCH |
| Backward-compatible bug fix | `v1.1.1` | Increment PATCH |
| Breaking change | `v2.0.0` | Increment MAJOR, reset MINOR and PATCH |

The current application version is `2.1.0`. The last stable release is `2.0.0`.

## Single source of truth

[`version.json`](version.json) defines the version, release date, status, last
stable version, and the append-only release history. On startup the server:

1. Reads `version.json`.
2. Exposes it at `GET /api/version`.
3. Seeds release records with `INSERT ... ON CONFLICT DO NOTHING`, so existing database edits are never overwritten.

`GET /api/releases` combines the deployed version with the published release
from the database. This keeps **deployment** (installed code) separate from
**release** (official availability).

## How to increase the version

```bash
npm run version:bump -- 2.1.1 "Fix release date formatting"
```

The script:

- validates that the new version is greater than the current one;
- updates `version.json`, `package.json`, `package-lock.json`, `client/package.json`, and `client/package-lock.json`;
- prepends a draft release record to the history;
- preserves every previous release record.

It does not commit, tag, push, or deploy. Update `CHANGELOG.md` and
`RELEASE_NOTES.md` afterwards.

## How to create and publish a release

1. Bump the version as above.
2. Write release notes and changelog entries.
3. Run `npm test` and `npm run build`.
4. Commit with a meaningful message, for example `feat: add release history`.
5. Push to `Task-Tracker-testing` first and verify it there.
6. After approval, synchronize to `Task-Tracker-main`.
7. Create and push the official tag:

   ```bash
   git tag -a v2.1.1 -m "Release v2.1.1"
   git push origin v2.1.1
   ```

   Never overwrite or delete an existing tag, and never force-push.

8. Let Render build the new commit. Confirm `/health` reports the new version.
9. Sign in to the Releases page with the administrator token, create/review the draft, then click **Publish**. Only administrators can publish.
10. Optionally enable feature flags to expose new behavior gradually.

## How to view previous releases

- In the app, open **Releases → Version History** and expand a version row.
- Administrators can also view the audit log at the bottom of the page.
- The API endpoint `GET /api/releases` returns all preserved records.
- Git history and tags remain the authoritative source for code state:

  ```bash
  git tag --list
  git show v2.0.0 --stat
  ```

## Deployment versus release

| Operation | Where | Effect |
| --- | --- | --- |
| Deploy | Render dashboard or a push to the configured branch | Builds and installs code |
| Publish release | Releases page (admin only) | Marks the version officially available |
| Enable feature flag | Releases page (admin only) | Exposes specific behavior to ordinary users |
| Rollback plan | Releases page (admin only) | Records an audited recovery plan; changes nothing |

## Render compatibility

`render.yaml` keeps the existing Node web service, build command, start
command, health check, and database wiring. Render injects
`RENDER_GIT_COMMIT`; the version endpoint reports it as `deployedCommit`.
No secrets belong in `render.yaml`. Set `DATABASE_URL`, `DATABASE_SSL`,
`NODE_ENV`, and `ADMIN_TOKEN` in the Render Environment tab.
