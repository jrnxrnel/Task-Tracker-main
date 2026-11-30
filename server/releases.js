// =====================================================================
// Release management storage and rollback planning.
//
// Every migration here is additive: CREATE TABLE IF NOT EXISTS and
// INSERT ... ON CONFLICT DO NOTHING. No release record or user task is
// ever deleted, and no existing column is dropped or rewritten.
// =====================================================================

const { compareVersions, normalizeVersion, toGitTag } = require('./version');

const RELEASE_STATUSES = ['Draft', 'Published', 'Archived'];

const DEFAULT_FLAGS = [
  {
    key: 'releaseNotes',
    description: 'Show the latest release notes on the About and Releases pages.',
    enabled: false,
  },
  {
    key: 'versionBanner',
    description: 'Show the "what is new" banner on the dashboard.',
    enabled: false,
  },
];

function parseList(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string');
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

// Admin forms use one item per line. Stored database values remain JSON.
function parseInputList(value) {
  if (Array.isArray(value)) return parseList(value);
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) return parseList(trimmed);
  return trimmed
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function serializeRelease(row) {
  if (!row) return null;
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    releaseDate: row.release_date ? String(row.release_date).slice(0, 10) : null,
    description: row.description || '',
    features: parseList(row.features),
    bugFixes: parseList(row.bug_fixes),
    improvements: parseList(row.improvements),
    status: row.status,
    stable: Boolean(row.is_stable),
    gitTag: row.git_tag || toGitTag(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateReleaseInput(body) {
  const input = body || {};
  const version = normalizeVersion(input.version);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const releaseDate =
    typeof input.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate)
      ? input.releaseDate
      : new Date().toISOString().slice(0, 10);

  if (!version) {
    return { error: 'Version must use MAJOR.MINOR.PATCH format (for example 2.1.1).' };
  }
  if (!title || title.length > 120) {
    return { error: 'Release title must be between 1 and 120 characters.' };
  }

  return {
    value: {
      version,
      title,
      releaseDate,
      description: typeof input.description === 'string' ? input.description.trim() : '',
      features: parseInputList(input.features),
      bugFixes: parseInputList(input.bugFixes),
      improvements: parseInputList(input.improvements),
      status: 'Draft',
      stable: false,
      gitTag: toGitTag(version),
    },
  };
}

function buildRollbackPlan({ currentVersion, targetRelease, reason }) {
  const targetVersion = targetRelease?.version;
  const tag = targetRelease?.gitTag || toGitTag(targetVersion);
  const safeReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';

  return {
    type: 'planned',
    executed: false,
    currentVersion,
    targetVersion,
    targetTitle: targetRelease?.title || null,
    gitTag: tag,
    reason: safeReason,
    createdAt: new Date().toISOString(),
    steps: [
      `Verify the stable tag exists: git show ${tag}`,
      `Create a recovery branch: git switch -c rollback/${tag}`,
      `Restore that source tree: git checkout ${tag} -- .`,
      'Run the existing test suite and production build, then commit the recovery change.',
      'In Render, open the service, choose Deploys, and redeploy the last successful deploy or deploy the recovery commit.',
      'Confirm the health endpoint reports the restored version before announcing the rollback.',
    ],
    databaseWarning:
      'No database operation is performed by this planner. Tasks, users, releases, and audit rows are preserved. See ROLLBACK_GUIDE.md before restoring any backup.',
  };
}

async function initialize(pool, config) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS releases (
      id SERIAL PRIMARY KEY,
      version TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      release_date DATE NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      features JSONB NOT NULL DEFAULT '[]'::jsonb,
      bug_fixes JSONB NOT NULL DEFAULT '[]'::jsonb,
      improvements JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'Draft',
      is_stable BOOLEAN NOT NULL DEFAULT FALSE,
      git_tag TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS release_audit (
      id SERIAL PRIMARY KEY,
      action TEXT NOT NULL,
      version TEXT,
      target_version TEXT,
      detail TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT 'admin',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      description TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Seed from the centralized configuration without overwriting anything an
  // administrator has already changed in the database.
  for (const release of config.releases || []) {
    const version = normalizeVersion(release.version);
    if (!version) continue;

    await pool.query(
      `INSERT INTO releases
        (version, title, release_date, description, features, bug_fixes, improvements, status, is_stable, git_tag)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10)
       ON CONFLICT (version) DO NOTHING`,
      [
        version,
        release.title || version,
        release.releaseDate || new Date().toISOString().slice(0, 10),
        release.description || '',
        JSON.stringify(release.features || []),
        JSON.stringify(release.bugFixes || []),
        JSON.stringify(release.improvements || []),
        RELEASE_STATUSES.includes(release.status) ? release.status : 'Draft',
        Boolean(release.stable),
        release.gitTag || toGitTag(version),
      ]
    );
  }

  for (const flag of DEFAULT_FLAGS) {
    await pool.query(
      `INSERT INTO feature_flags (key, description, enabled)
       VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING`,
      [flag.key, flag.description, flag.enabled]
    );
  }
}

async function listReleases(pool) {
  const result = await pool.query(
    'SELECT * FROM releases ORDER BY release_date DESC, id DESC'
  );
  return result.rows.map(serializeRelease);
}

async function getRelease(pool, version) {
  const normalized = normalizeVersion(version);
  if (!normalized) return null;
  const result = await pool.query('SELECT * FROM releases WHERE version = $1', [normalized]);
  return serializeRelease(result.rows[0]);
}

async function createRelease(pool, value) {
  const result = await pool.query(
    `INSERT INTO releases
      (version, title, release_date, description, features, bug_fixes, improvements, status, is_stable, git_tag)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10)
     ON CONFLICT (version) DO NOTHING
     RETURNING *`,
    [
      value.version,
      value.title,
      value.releaseDate,
      value.description,
      JSON.stringify(value.features),
      JSON.stringify(value.bugFixes),
      JSON.stringify(value.improvements),
      'Draft',
      false,
      value.gitTag,
    ]
  );
  return serializeRelease(result.rows[0]);
}

async function updateReleaseStatus(pool, version, status) {
  const result = await pool.query(
    `UPDATE releases SET status = $1, updated_at = NOW()
     WHERE version = $2 RETURNING *`,
    [status, normalizeVersion(version)]
  );
  return serializeRelease(result.rows[0]);
}

async function markStable(pool, version) {
  const result = await pool.query(
    `UPDATE releases SET is_stable = TRUE, updated_at = NOW()
     WHERE version = $1 RETURNING *`,
    [normalizeVersion(version)]
  );
  return serializeRelease(result.rows[0]);
}

async function logAudit(pool, action, fields = {}) {
  await pool.query(
    `INSERT INTO release_audit (action, version, target_version, detail, actor)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      String(action),
      normalizeVersion(fields.version) || null,
      normalizeVersion(fields.targetVersion) || null,
      String(fields.detail || '').slice(0, 1000),
      'admin',
    ]
  );
}

async function listAudit(pool, limit = 100) {
  const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 200) : 100;
  const result = await pool.query(
    `SELECT id, action, version, target_version, detail, actor, created_at
     FROM release_audit ORDER BY id DESC LIMIT ${safeLimit}`
  );
  return result.rows;
}

async function listFlags(pool) {
  const result = await pool.query(
    'SELECT key, description, enabled, updated_at FROM feature_flags ORDER BY key ASC'
  );
  return result.rows.map((row) => ({
    key: row.key,
    description: row.description,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at,
  }));
}

async function publicFlags(pool) {
  const flags = await listFlags(pool);
  return flags.reduce((accumulator, flag) => {
    accumulator[flag.key] = flag.enabled;
    return accumulator;
  }, {});
}

async function setFlag(pool, key, enabled) {
  const result = await pool.query(
    `UPDATE feature_flags SET enabled = $1, updated_at = NOW()
     WHERE key = $2 RETURNING key, description, enabled`,
    [Boolean(enabled), String(key)]
  );
  return result.rows[0]
    ? { ...result.rows[0], enabled: Boolean(result.rows[0].enabled) }
    : null;
}

function summarize(releases, config) {
  const published = releases.filter((release) => release.status === 'Published');
  const stable = releases.filter((release) => release.stable);

  const currentRelease =
    published.sort((a, b) => compareVersions(b.version, a.version))[0] ||
    releases.find((release) => release.version === config.version) ||
    null;

  const lastStableVersion =
    stable.sort((a, b) => compareVersions(b.version, a.version))[0]?.version ||
    config.lastStableVersion ||
    null;

  return {
    deployedVersion: config.version,
    currentRelease,
    lastStableVersion,
    deployedCommit: config.deployedCommit || null,
  };
}

module.exports = {
  RELEASE_STATUSES,
  DEFAULT_FLAGS,
  parseList,
  parseInputList,
  serializeRelease,
  validateReleaseInput,
  buildRollbackPlan,
  initialize,
  listReleases,
  getRelease,
  createRelease,
  updateReleaseStatus,
  markStable,
  logAudit,
  listAudit,
  listFlags,
  publicFlags,
  setFlag,
  summarize,
};
