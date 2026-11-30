const test = require('node:test');
const assert = require('node:assert/strict');

// Run the real Express app against an in-memory fake of the pg Pool. This
// verifies routing, permissions, release history, and rollback logging
// without requiring a live PostgreSQL server.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://fake/fake';
process.env.PORT = '0';
process.env.ADMIN_TOKEN = 'integration-admin-token';
process.env.DATABASE_SSL = 'false';

const releases = [
  {
    id: 1,
    version: '2.1.0',
    title: 'Version and Release Management',
    release_date: '2026-11-30',
    description: 'Current release',
    features: '[]',
    bug_fixes: '[]',
    improvements: '[]',
    status: 'Published',
    is_stable: false,
    git_tag: 'v2.1.0',
    created_at: '2026-11-30T00:00:00.000Z',
    updated_at: '2026-11-30T00:00:00.000Z',
  },
  {
    id: 2,
    version: '2.0.0',
    title: 'Stable v2 Dashboard',
    release_date: '2026-11-29',
    description: 'Previous stable release',
    features: '[]',
    bug_fixes: '[]',
    improvements: '[]',
    status: 'Archived',
    is_stable: true,
    git_tag: 'v2.0.0',
    created_at: '2026-11-29T00:00:00.000Z',
    updated_at: '2026-11-29T00:00:00.000Z',
  },
];

const flags = [
  { key: 'releaseNotes', description: 'notes', enabled: false, updated_at: null },
  { key: 'versionBanner', description: 'banner', enabled: false, updated_at: null },
];
const audits = [];
let nextReleaseId = 3;
let nextAuditId = 1;

const fakePool = {
  async query(sql, params = []) {
    const statement = String(sql).replace(/\s+/g, ' ').trim();

    if (statement.includes('CREATE TABLE IF NOT EXISTS')) return { rows: [], rowCount: 0 };
    if (statement.includes('information_schema.columns')) return { rows: [], rowCount: 0 };
    if (statement.includes('ALTER TABLE tasks')) return { rows: [], rowCount: 0 };

    if (statement.includes('INSERT INTO release_audit')) {
      audits.push({
        id: nextAuditId++,
        action: params[0],
        version: params[1],
        target_version: params[2],
        detail: params[3],
        actor: params[4],
        created_at: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    if (statement.includes('FROM release_audit ORDER BY id DESC')) {
      return { rows: [...audits].reverse().slice(0, params[0]), rowCount: audits.length };
    }

    if (statement.includes('INSERT INTO feature_flags')) {
      if (!flags.some((flag) => flag.key === params[0])) {
        flags.push({ key: params[0], description: params[1], enabled: params[2], updated_at: null });
      }
      return { rows: [], rowCount: 0 };
    }

    if (statement.includes('SELECT key, description, enabled')) {
      return { rows: [...flags].sort((a, b) => a.key.localeCompare(b.key)), rowCount: flags.length };
    }

    if (statement.includes('UPDATE feature_flags')) {
      const flag = flags.find((item) => item.key === params[1]);
      if (!flag) return { rows: [], rowCount: 0 };
      flag.enabled = params[0];
      return { rows: [{ ...flag }], rowCount: 1 };
    }

    if (statement.includes('SELECT * FROM releases ORDER BY')) {
      return { rows: releases, rowCount: releases.length };
    }

    if (statement.includes('SELECT * FROM releases WHERE version')) {
      const found = releases.find((release) => release.version === params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (statement.includes('UPDATE releases SET status')) {
      const found = releases.find((release) => release.version === params[1]);
      if (!found) return { rows: [], rowCount: 0 };
      found.status = params[0];
      return { rows: [{ ...found }], rowCount: 1 };
    }

    if (statement.includes('UPDATE releases SET is_stable')) {
      const found = releases.find((release) => release.version === params[0]);
      if (!found) return { rows: [], rowCount: 0 };
      found.is_stable = true;
      return { rows: [{ ...found }], rowCount: 1 };
    }

    if (statement.includes('INSERT INTO releases')) {
      if (releases.some((release) => release.version === params[0])) {
        return { rows: [], rowCount: 0 };
      }
      const row = {
        id: nextReleaseId++,
        version: params[0],
        title: params[1],
        release_date: params[2],
        description: params[3],
        features: params[4],
        bug_fixes: params[5],
        improvements: params[6],
        status: params[7],
        is_stable: params[8],
        git_tag: params[9],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      releases.push(row);
      return { rows: statement.includes('RETURNING') ? [{ ...row }] : [], rowCount: 1 };
    }

    if (statement.includes('FROM tasks ORDER BY id')) {
      return {
        rows: [{ id: 7, title: 'Existing task', completed: false, created_at: '2026-11-27T00:00:00.000Z' }],
        rowCount: 1,
      };
    }

    return { rows: [], rowCount: 0 };
  },
};

const pgPath = require.resolve('pg');
require.cache[pgPath] = {
  id: pgPath,
  filename: pgPath,
  loaded: true,
  exports: { Pool: class FakePool { constructor() { return fakePool; } } },
};

async function request(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

test('API serves version history and enforces administrator permissions', async (t) => {
  const { start } = require('../server/index');
  const server = await start();
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  const version = await request(base, '/api/version');
  assert.equal(version.status, 200);
  assert.equal(version.body.version, '2.1.0');
  assert.equal(version.body.adminAvailable, true);
  assert.equal(version.body.lastStableVersion, '2.0.0');

  const history = await request(base, '/api/releases');
  assert.equal(history.status, 200);
  assert.ok(history.body.releases.some((release) => release.version === '2.0.0'));
  assert.equal(history.body.lastStableVersion, '2.0.0');

  const unauthorized = await request(base, '/api/admin/audit');
  assert.equal(unauthorized.status, 401);

  const wrongToken = await request(base, '/api/admin/audit', {
    headers: { 'X-Admin-Token': 'wrong' },
  });
  assert.equal(wrongToken.status, 401);

  const adminHeaders = { 'X-Admin-Token': 'integration-admin-token' };
  const authorized = await request(base, '/api/admin/audit', { headers: adminHeaders });
  assert.equal(authorized.status, 200);

  const flag = await request(base, '/api/admin/flags/releaseNotes', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(flag.status, 200);
  assert.equal(flag.body.enabled, true);

  const publicFlags = await request(base, '/api/feature-flags');
  assert.equal(publicFlags.body.releaseNotes, true);

  const draft = await request(base, '/api/admin/releases', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      version: '2.1.1',
      title: 'Patch release',
      releaseDate: '2026-11-30',
      features: 'Bug fix note',
    }),
  });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.status, 'Draft');

  const published = await request(base, '/api/admin/releases/2.1.1/publish', {
    method: 'POST',
    headers: adminHeaders,
  });
  assert.equal(published.status, 200);
  assert.equal(published.body.status, 'Published');

  const stabilized = await request(base, '/api/admin/releases/2.1.1/stable', {
    method: 'POST',
    headers: adminHeaders,
  });
  assert.equal(stabilized.body.stable, true);

  const rollback = await request(base, '/api/admin/rollback', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ targetVersion: '2.0.0', reason: 'Failed release' }),
  });
  assert.equal(rollback.status, 201);
  assert.equal(rollback.body.executed, false);
  assert.equal(rollback.body.targetVersion, '2.0.0');
  assert.ok(rollback.body.steps.some((step) => step.includes('v2.0.0')));

  const finalAudit = await request(base, '/api/admin/audit', { headers: adminHeaders });
  assert.ok(finalAudit.body.some((entry) => entry.action === 'rollback_planned'));
  assert.ok(finalAudit.body.some((entry) => entry.action === 'release_published'));

  const tasks = await request(base, '/api/tasks');
  assert.equal(tasks.status, 200);
  assert.equal(tasks.body[0].title, 'Existing task');
});
