import { useState } from 'react';

const EMPTY_FORM = {
  version: '',
  title: '',
  releaseDate: new Date().toISOString().slice(0, 10),
  description: '',
  features: '',
  bugFixes: '',
  improvements: '',
};

function StatusPill({ status }) {
  return <span className={`release-status ${String(status || 'draft').toLowerCase()}`}>{status}</span>;
}

export default function AdminPanel({
  versionInfo,
  data,
  flags,
  token,
  unlocked,
  onUnlock,
  onLock,
  onAction,
  formatDate,
}) {
  const [tokenInput, setTokenInput] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [targetVersion, setTargetVersion] = useState('');
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [lastPlan, setLastPlan] = useState(null);
  const [busy, setBusy] = useState(false);

  const releases = data?.releases || [];
  const audit = data?.audit || [];
  const stableTargets = releases.filter(
    (release) => release.stable && release.version !== data?.deployedVersion
  );
  const selectedTarget = targetVersion || stableTargets[0]?.version || '';

  async function runAction(path, options, message) {
    setBusy(true);
    try {
      const result = await onAction(path, options, message);
      if (result?.type === 'planned') setLastPlan(result);
      return Boolean(result);
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(event) {
    event.preventDefault();
    const value = tokenInput.trim();
    if (!value) return;
    const ok = await onUnlock(value);
    if (ok) setTokenInput('');
  }

  function askConfirmation(config) {
    setConfirmation(config);
  }

  async function executeConfirmed() {
    if (!confirmation) return;
    const ok = await runAction(confirmation.path, confirmation.options, confirmation.message);
    if (ok) setConfirmation(null);
  }

  async function createRelease(event) {
    event.preventDefault();
    const ok = await runAction(
      '/releases',
      {
        method: 'POST',
        body: JSON.stringify({
          version: form.version,
          title: form.title,
          releaseDate: form.releaseDate,
          description: form.description,
          features: form.features,
          bugFixes: form.bugFixes,
          improvements: form.improvements,
        }),
      },
      'Draft release created.'
    );
    if (ok) {
      setForm(EMPTY_FORM);
      setShowCreate(false);
    }
  }

  if (!versionInfo?.adminAvailable) {
    return (
      <section className="panel admin-panel">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h3 className="panel-title">Administrator Controls</h3>
            <p className="panel-subtitle">Restricted to configured administrators.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="admin-notice">
            Admin features are disabled. Set <code>ADMIN_TOKEN</code> in the server environment to enable publishing and rollback controls.
          </div>
        </div>
      </section>
    );
  }

  if (!unlocked) {
    return (
      <section className="panel admin-panel">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h3 className="panel-title">Administrator Controls</h3>
            <p className="panel-subtitle">Enter the server-configured admin token to continue.</p>
          </div>
        </div>
        <div className="panel-body">
          <form className="admin-unlock-form" onSubmit={handleUnlock}>
            <input
              type="password"
              className="admin-input"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="Administrator token"
              aria-label="Administrator token"
              autoComplete="current-password"
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !tokenInput.trim()}>
              Unlock controls
            </button>
          </form>
          <p className="admin-footnote">The token is kept in this browser tab only and is sent solely to admin API routes.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="panel admin-panel">
      <div className="panel-header">
        <div className="panel-title-wrap">
          <h3 className="panel-title">Administrator Controls</h3>
          <p className="panel-subtitle">Publishing, feature flags, and rollback planning require confirmation.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onLock}>Lock controls</button>
      </div>

      <div className="panel-body admin-body">
        <div className="admin-section">
          <div className="admin-section-head">
            <h4>Draft a release</h4>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setShowCreate((open) => !open)}>
              {showCreate ? 'Close form' : 'New release'}
            </button>
          </div>
          {showCreate && (
            <form className="release-form" onSubmit={createRelease}>
              <div className="form-grid">
                <label>
                  <span>Version</span>
                  <input className="admin-input" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} placeholder="2.1.1" required />
                </label>
                <label>
                  <span>Title</span>
                  <input className="admin-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Patch release" required />
                </label>
                <label>
                  <span>Release date</span>
                  <input type="date" className="admin-input" value={form.releaseDate} onChange={(e) => setForm({ ...form, releaseDate: e.target.value })} required />
                </label>
              </div>
              <label className="form-block">
                <span>Description</span>
                <textarea className="admin-input" rows="2" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </label>
              <div className="form-grid">
                <label className="form-block">
                  <span>New features (one per line)</span>
                  <textarea className="admin-input" rows="3" value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} />
                </label>
                <label className="form-block">
                  <span>Bug fixes (one per line)</span>
                  <textarea className="admin-input" rows="3" value={form.bugFixes} onChange={(e) => setForm({ ...form, bugFixes: e.target.value })} />
                </label>
                <label className="form-block">
                  <span>Improvements (one per line)</span>
                  <textarea className="admin-input" rows="3" value={form.improvements} onChange={(e) => setForm({ ...form, improvements: e.target.value })} />
                </label>
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy}>Create draft</button>
            </form>
          )}
        </div>

        <div className="admin-section">
          <h4>Release actions</h4>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>Version</th><th>Status</th><th>Date</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {releases.map((release) => (
                  <tr key={release.version}>
                    <td><strong>v{release.version}</strong>{release.stable ? <span className="stable-mark">Stable</span> : null}</td>
                    <td><StatusPill status={release.status} /></td>
                    <td>{formatDate(release.releaseDate)}</td>
                    <td>
                      <div className="admin-row-actions">
                        {release.status !== 'Published' && release.status !== 'Archived' && (
                          <button
                            type="button"
                            className="btn btn-soft btn-sm"
                            disabled={busy}
                            onClick={() => askConfirmation({
                              title: `Publish v${release.version}?`,
                              message: 'The release becomes officially available to users. No source code is changed.',
                              confirmLabel: 'Publish release',
                              path: `/releases/${release.version}/publish`,
                              options: { method: 'POST' },
                              messageOnSuccess: `v${release.version} published.`,
                            })}
                          >
                            Publish
                          </button>
                        )}
                        {!release.stable && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => askConfirmation({
                              title: `Mark v${release.version} stable?`,
                              message: 'This version can then be selected as a rollback target. Previous stable records remain unchanged.',
                              confirmLabel: 'Mark stable',
                              path: `/releases/${release.version}/stable`,
                              options: { method: 'POST' },
                              messageOnSuccess: `v${release.version} marked stable.`,
                            })}
                          >
                            Mark stable
                          </button>
                        )}
                        {release.status !== 'Archived' && (
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-sm"
                            disabled={busy}
                            onClick={() => askConfirmation({
                              title: `Archive v${release.version}?`,
                              message: 'The release is marked Archived. Its record and notes are preserved permanently.',
                              confirmLabel: 'Archive release',
                              path: `/releases/${release.version}/archive`,
                              options: { method: 'POST' },
                              messageOnSuccess: `v${release.version} archived.`,
                            })}
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="admin-section">
          <h4>Feature flags</h4>
          <div className="flag-list">
            {Object.entries(flags || {}).map(([key, enabled]) => (
              <div className="flag-row" key={key}>
                <div>
                  <strong>{key}</strong>
                  <span>{enabled ? 'Enabled for all users' : 'Disabled for ordinary users'}</span>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${enabled ? 'btn-danger-ghost' : 'btn-soft'}`}
                  disabled={busy}
                  onClick={() => runAction(
                    `/flags/${key}`,
                    { method: 'POST', body: JSON.stringify({ enabled: !enabled }) },
                    `${key} ${enabled ? 'disabled' : 'enabled'}.`
                  )}
                >
                  {enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="admin-section">
          <h4>Rollback planner</h4>
          <p className="admin-help">
            Prepares a recovery plan for a stable version and records it in the audit log. This does not change code, deployments, or database rows.
          </p>
          <div className="rollback-form">
            <label>
              <span>Target stable version</span>
              <select
                className="admin-input"
                value={selectedTarget}
                onChange={(event) => setTargetVersion(event.target.value)}
                disabled={stableTargets.length === 0}
              >
                {stableTargets.length === 0 ? (
                  <option value="">No earlier stable version</option>
                ) : (
                  stableTargets.map((release) => (
                    <option key={release.version} value={release.version}>
                      v{release.version} · {release.title}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label>
              <span>Reason</span>
              <input
                className="admin-input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. failed release on Render"
              />
            </label>
            <button
              type="button"
              className="btn btn-danger-ghost"
              disabled={busy || !selectedTarget}
              onClick={() => askConfirmation({
                title: `Plan rollback to v${selectedTarget}?`,
                message: 'This records a recovery plan and audit entry only. You will still use Git tags and Render controls to restore the deployed source.',
                confirmLabel: 'Record rollback plan',
                path: '/rollback',
                options: {
                  method: 'POST',
                  body: JSON.stringify({ targetVersion: selectedTarget, reason }),
                },
                messageOnSuccess: `Rollback plan to v${selectedTarget} recorded.`,
              })}
            >
              Plan rollback
            </button>
          </div>
          {lastPlan && (
            <div className="plan-result">
              <strong>Recovery plan · {lastPlan.gitTag}</strong>
              <p>{lastPlan.databaseWarning}</p>
              <ol>
                {lastPlan.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </div>
          )}
        </div>

        <div className="admin-section">
          <h4>Recent activity</h4>
          <div className="audit-list">
            {audit.length === 0 ? (
              <p className="loading-text">No activity recorded yet.</p>
            ) : (
              audit.slice(0, 20).map((entry) => (
                <div className="audit-row" key={entry.id}>
                  <span className="audit-action">{entry.action}</span>
                  <span>{entry.detail}</span>
                  <time>{formatDate(entry.created_at)}</time>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {confirmation && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmation(null);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="admin-confirm-title">
            <h2 className="modal-title" id="admin-confirm-title">{confirmation.title}</h2>
            <p className="modal-text">{confirmation.message}</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmation(null)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={executeConfirmed} disabled={busy}>
                {busy ? 'Working…' : confirmation.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
