import { useState } from 'react';
import AdminPanel from './AdminPanel.jsx';

const STATUS_LABELS = {
  Draft: 'Draft',
  Published: 'Published',
  Archived: 'Archived',
};

function Icon({ name, size = 18 }) {
  const paths = {
    tag: <><path d="M20.6 13.6 13.6 20.6a2 2 0 0 1-2.8 0L3 12.8V3h9.8l7.8 7.8a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.2" /></>,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7" /><polyline points="3 4 3 9 8 9" /><polyline points="12 7 12 12 16 14" /></>,
    shield: <><path d="M12 3 4 6v5c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V6Z" /><polyline points="9 12 11 14 15 10" /></>,
    rocket: <><path d="M14 4c3 0 6-1 6-1s-1 3-1 6l-7 7-4-4Z" /><path d="M8 12 5 15l4 4 3-3" /><circle cx="15" cy="9" r="1.5" /></>,
    undo: <><polyline points="9 14 4 9 9 4" /><path d="M4 9h10a6 6 0 0 1 6 6v1" /></>,
    check: <polyline points="20 6 9 17 4 12" />,
    alert: <><circle cx="12" cy="12" r="9" /><line x1="12" y1="8" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
    close: <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>,
  };

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function StatusBadge({ status }) {
  return (
    <span className={`release-status ${String(status || 'draft').toLowerCase()}`}>
      {STATUS_LABELS[status] || status || 'Draft'}
    </span>
  );
}

function NoteList({ title, items }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="release-note-group">
      <h5>{title}</h5>
      <ul>
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

export default function ReleasesPanel({
  versionInfo,
  data,
  flags,
  adminToken,
  adminUnlocked,
  onUnlock,
  onLock,
  onAdminAction,
  formatDate,
}) {
  const [expanded, setExpanded] = useState(null);
  const releases = data?.releases || [];
  const currentRelease = data?.currentRelease || null;
  const deployedVersion = data?.deployedVersion || versionInfo?.version || '—';
  const lastStableVersion = data?.lastStableVersion || versionInfo?.lastStableVersion || '—';
  const showNotes = Boolean(flags.releaseNotes || adminUnlocked);

  return (
    <section className="releases-view" aria-label="Version and release management">
      <div className="page-heading">
        <div className="page-heading-copy">
          <h2 className="page-title">Version &amp; Release Management</h2>
          <p className="page-subtitle">
            Deployment installs code. Publishing makes a version officially available.
          </p>
        </div>
      </div>

      <div className="version-grid">
        <article className="version-card">
          <span className="version-card-label"><Icon name="rocket" size={15} /> Current Application Version</span>
          <strong className="version-card-value">v{deployedVersion}</strong>
          <span className="version-card-hint">Deployed build · {versionInfo?.deployedCommit?.slice(0, 8) || 'local commit'}</span>
        </article>
        <article className="version-card">
          <span className="version-card-label"><Icon name="tag" size={15} /> Current Release</span>
          <strong className="version-card-value">v{currentRelease?.version || deployedVersion}</strong>
          <span className="version-card-hint">
            {currentRelease ? <StatusBadge status={currentRelease.status} /> : 'No published release yet'}
          </span>
        </article>
        <article className="version-card">
          <span className="version-card-label"><Icon name="history" size={15} /> Release Date</span>
          <strong className="version-card-value version-card-date">
            {currentRelease?.releaseDate ? formatDate(currentRelease.releaseDate) : '—'}
          </strong>
          <span className="version-card-hint">{currentRelease?.title || 'Not published'}</span>
        </article>
        <article className="version-card">
          <span className="version-card-label"><Icon name="shield" size={15} /> Last Stable Version</span>
          <strong className="version-card-value">v{lastStableVersion}</strong>
          <span className="version-card-hint">Recovery target · {lastStableVersion ? `v${lastStableVersion}` : 'not set'}</span>
        </article>
      </div>

      <section className="panel release-explainer">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h3 className="panel-title">Deployment vs. Release</h3>
            <p className="panel-subtitle">Two separate controls, one traceable history.</p>
          </div>
        </div>
        <div className="panel-body explainer-grid">
          <div>
            <h4>Deployment</h4>
            <p>Render builds and installs the code from a Git commit. The deployed version is read from the centralized <code>version.json</code>.</p>
          </div>
          <div>
            <h4>Release</h4>
            <p>An administrator publishes a release record. Feature flags control when new behavior becomes visible to ordinary users.</p>
          </div>
          <div>
            <h4>Rollback</h4>
            <p>This page records a recovery plan. Source and deployment recovery are performed with Git tags and Render's redeploy controls, never by deleting data.</p>
          </div>
        </div>
      </section>

      {showNotes && currentRelease && (
        <section className="panel release-notes-panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <h3 className="panel-title">Latest Release Notes</h3>
              <p className="panel-subtitle">v{currentRelease.version} · {currentRelease.title}</p>
            </div>
          </div>
          <div className="panel-body">
            <p className="release-description">{currentRelease.description}</p>
            <NoteList title="New features" items={currentRelease.features} />
            <NoteList title="Bug fixes" items={currentRelease.bugFixes} />
            <NoteList title="Improvements" items={currentRelease.improvements} />
          </div>
        </section>
      )}

      <section className="panel release-history-panel">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h3 className="panel-title">Version History</h3>
            <p className="panel-subtitle">{releases.length} preserved release record{releases.length === 1 ? '' : 's'}</p>
          </div>
        </div>
        <div className="panel-body release-list">
          {releases.length === 0 ? (
            <p className="loading-text">No release records found.</p>
          ) : (
            releases.map((release) => {
              const isOpen = expanded === release.version;
              return (
                <article className={`release-row ${isOpen ? 'is-open' : ''}`} key={release.version}>
                  <button
                    type="button"
                    className="release-row-main"
                    onClick={() => setExpanded(isOpen ? null : release.version)}
                    aria-expanded={isOpen}
                  >
                    <span className="release-version">v{release.version}</span>
                    <span className="release-row-copy">
                      <strong>{release.title}</strong>
                      <small>
                        {formatDate(release.releaseDate)} · {release.gitTag}
                        {release.stable ? ' · Stable' : ''}
                      </small>
                    </span>
                    <StatusBadge status={release.status} />
                    <span className="release-chevron">{isOpen ? '−' : '+'}</span>
                  </button>
                  {isOpen && (
                    <div className="release-row-detail">
                      <p className="release-description">{release.description || 'No description provided.'}</p>
                      <NoteList title="New features" items={release.features} />
                      <NoteList title="Bug fixes" items={release.bugFixes} />
                      <NoteList title="Improvements" items={release.improvements} />
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      <section className="panel rollback-info-panel">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h3 className="panel-title">Rollback Information</h3>
            <p className="panel-subtitle">A recovery path, not an automatic code change.</p>
          </div>
        </div>
        <div className="panel-body rollback-grid">
          <div>
            <span className="rollback-label">Last stable version</span>
            <strong>v{lastStableVersion}</strong>
            <code>v{lastStableVersion}</code>
          </div>
          <div>
            <span className="rollback-label">Source recovery</span>
            <p>Check out the stable tag, build locally, and redeploy that commit from Render's Deploys page.</p>
          </div>
          <div>
            <span className="rollback-label">Data safety</span>
            <p>Tasks, accounts, releases, and audit records are never deleted. Database restoration is a manual, documented operation.</p>
          </div>
        </div>
      </section>

      <AdminPanel
        versionInfo={versionInfo}
        data={data}
        flags={flags}
        token={adminToken}
        unlocked={adminUnlocked}
        onUnlock={onUnlock}
        onLock={onLock}
        onAction={onAdminAction}
        formatDate={formatDate}
      />
    </section>
  );
}
