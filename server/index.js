// =====================================================================
// Task Tracker - backend (Version 2.0)
// Node.js + Express + PostgreSQL.
// This one file does two jobs:
//   1. answers the task API requests
//   2. serves the built React files from client/dist
// =====================================================================

// Read variables from .env into process.env. This is for local
// development only; on Render we add the same variable in the dashboard.
require('dotenv').config();

const path = require('path');
const express = require('express');
const { Pool } = require('pg');
const { loadVersionConfig, normalizeVersion } = require('./version');
const { createAdminGuard } = require('./admin');
const releaseStore = require('./releases');

// One centralized file supplies the version to the API, the UI, and both
// package manifests. Render injects RENDER_GIT_COMMIT when available.
const versionConfig = loadVersionConfig(path.join(__dirname, '..', 'version.json'));
versionConfig.deployedCommit =
  process.env.RENDER_GIT_COMMIT || versionConfig.gitCommit || null;

// ---------------------------------------------------------------------
// 1. Stop early if the database address is missing
// ---------------------------------------------------------------------
// A missing DATABASE_URL is a configuration problem, not a code problem.
// Print one clear line and exit with status 1, so the deployment log says
// exactly what is wrong instead of failing later with a confusing error.
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not defined');
  console.error('Set it in .env locally, or in the Render Environment tab.');
  process.exit(1);
}

// ---------------------------------------------------------------------
// 2. Create one connection pool for the whole app
// ---------------------------------------------------------------------
// Render's PostgreSQL requires SSL. Local PostgreSQL usually does not.
// SSL turns on when NODE_ENV=production, or when DATABASE_SSL=true.
// Do not assume Render sets NODE_ENV: open the Render Environment tab and
// check. If it is not there, add DATABASE_SSL=true yourself.
// DATABASE_SSL=false forces SSL off (some internal Render URLs need that).
const useSSL = process.env.DATABASE_SSL
  ? process.env.DATABASE_SSL === 'true'
  : process.env.NODE_ENV === 'production';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // rejectUnauthorized:false means "encrypt the connection, but do not
  // require a local copy of Render's certificate". That is the usual
  // setting for a hosted database.
  ssl: useSSL ? { rejectUnauthorized: false } : false,
});

const app = express();

// Render gives the app a port through PORT. Locally we fall back to 3000.
const PORT = process.env.PORT || 3000;

// Let Express read JSON bodies, so req.body works in POST requests.
app.use(express.json());

const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  : null;

app.use((req, res, next) => {
  const origin = req.headers.origin;
  const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  const isAllowedOrigin = corsOrigins ? corsOrigins.includes(origin) : isLocalOrigin;

  if (origin && isAllowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

// ---------------------------------------------------------------------
// 3. API routes
// ---------------------------------------------------------------------

const TASK_COLUMNS = 'id, title, completed, created_at';
const taskPaths = ['/api/tasks', '/tasks'];
const taskPathsWithId = ['/api/tasks/:id', '/tasks/:id'];

function serializeTask(row) {
  return {
    id: row.id,
    title: row.title,
    completed: Boolean(row.completed),
    done: Boolean(row.completed),
    created_at: row.created_at,
  };
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parseTitle(value) {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  return title.length > 0 && title.length <= 200 ? title : null;
}

function parseCompleted(body) {
  if (typeof body?.completed === 'boolean') return body.completed;
  if (typeof body?.done === 'boolean') return body.done;
  return null;
}

app.get(['/health', '/api/health'], async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      status: 'ok',
      database: 'connected',
      version: versionConfig.version,
    });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

// Public version information. This is safe to show to every user.
app.get(['/api/version', '/version'], (req, res) => {
  res.json({
    application: versionConfig.application,
    version: versionConfig.version,
    releaseDate: versionConfig.releaseDate,
    status: versionConfig.status,
    description: versionConfig.description,
    lastStableVersion: versionConfig.lastStableVersion,
    deployedCommit: versionConfig.deployedCommit,
    adminAvailable: Boolean(process.env.ADMIN_TOKEN),
    history: (versionConfig.releases || []).map((release) => ({
      version: release.version,
      title: release.title,
      releaseDate: release.releaseDate,
      status: release.status,
      stable: Boolean(release.stable),
      gitTag: release.gitTag,
    })),
  });
});

// Public release history and feature flag state.
app.get('/api/releases', async (req, res) => {
  try {
    const releases = await releaseStore.listReleases(pool);
    const flags = await releaseStore.publicFlags(pool);
    res.json({
      ...releaseStore.summarize(releases, versionConfig),
      releases,
      flags,
    });
  } catch (err) {
    console.error('GET /api/releases failed:', err.message);
    res.status(500).json({ error: 'Could not load releases' });
  }
});

app.get('/api/feature-flags', async (req, res) => {
  try {
    res.json(await releaseStore.publicFlags(pool));
  } catch (err) {
    console.error('GET /api/feature-flags failed:', err.message);
    res.status(500).json({ error: 'Could not load feature flags' });
  }
});

// ---------------------------------------------------------------------
// Administrator-only release controls.
// A missing ADMIN_TOKEN disables every route below (fail closed).
// ---------------------------------------------------------------------
const requireAdmin = createAdminGuard(() => process.env.ADMIN_TOKEN);

app.post('/api/admin/releases', requireAdmin, async (req, res) => {
  const { value, error } = releaseStore.validateReleaseInput(req.body);
  if (error) return res.status(400).json({ error });

  try {
    if (await releaseStore.getRelease(pool, value.version)) {
      return res.status(409).json({ error: `Release ${value.version} already exists.` });
    }

    const release = await releaseStore.createRelease(pool, value);
    await releaseStore.logAudit(pool, 'release_created', {
      version: value.version,
      detail: `Created draft: ${value.title}`,
    });
    return res.status(201).json(release);
  } catch (err) {
    console.error('POST /api/admin/releases failed:', err.message);
    return res.status(500).json({ error: 'Could not create release' });
  }
});

app.post('/api/admin/releases/:version/publish', requireAdmin, async (req, res) => {
  try {
    const release = await releaseStore.getRelease(pool, req.params.version);
    if (!release) return res.status(404).json({ error: 'Release not found' });
    if (release.status === 'Archived') {
      return res.status(400).json({ error: 'Archived releases cannot be republished.' });
    }

    const updated = await releaseStore.updateReleaseStatus(pool, release.version, 'Published');
    await releaseStore.logAudit(pool, 'release_published', {
      version: release.version,
      detail: `Published release: ${release.title}`,
    });
    return res.json(updated);
  } catch (err) {
    console.error('POST /api/admin/releases/:version/publish failed:', err.message);
    return res.status(500).json({ error: 'Could not publish release' });
  }
});

app.post('/api/admin/releases/:version/archive', requireAdmin, async (req, res) => {
  try {
    const release = await releaseStore.getRelease(pool, req.params.version);
    if (!release) return res.status(404).json({ error: 'Release not found' });

    const updated = await releaseStore.updateReleaseStatus(pool, release.version, 'Archived');
    await releaseStore.logAudit(pool, 'release_archived', {
      version: release.version,
      detail: `Archived release: ${release.title}`,
    });
    return res.json(updated);
  } catch (err) {
    console.error('POST /api/admin/releases/:version/archive failed:', err.message);
    return res.status(500).json({ error: 'Could not archive release' });
  }
});

app.post('/api/admin/releases/:version/stable', requireAdmin, async (req, res) => {
  try {
    const release = await releaseStore.getRelease(pool, req.params.version);
    if (!release) return res.status(404).json({ error: 'Release not found' });

    const updated = await releaseStore.markStable(pool, release.version);
    await releaseStore.logAudit(pool, 'release_marked_stable', {
      version: release.version,
      detail: `Marked stable: ${release.title}`,
    });
    return res.json(updated);
  } catch (err) {
    console.error('POST /api/admin/releases/:version/stable failed:', err.message);
    return res.status(500).json({ error: 'Could not mark release stable' });
  }
});

app.post('/api/admin/flags/:key', requireAdmin, async (req, res) => {
  const enabled = req.body?.enabled === true || req.body?.enabled === 'true';
  try {
    const flag = await releaseStore.setFlag(pool, req.params.key, enabled);
    if (!flag) return res.status(404).json({ error: 'Feature flag not found' });

    await releaseStore.logAudit(pool, enabled ? 'flag_enabled' : 'flag_disabled', {
      version: versionConfig.version,
      detail: `Feature flag: ${flag.key}`,
    });
    return res.json(flag);
  } catch (err) {
    console.error('POST /api/admin/flags/:key failed:', err.message);
    return res.status(500).json({ error: 'Could not update feature flag' });
  }
});

// Rollback planner: records intent and returns recovery instructions.
// It never changes source code, deployed builds, or database rows.
app.post('/api/admin/rollback', requireAdmin, async (req, res) => {
  const targetVersion = normalizeVersion(req.body?.targetVersion);
  if (!targetVersion) {
    return res.status(400).json({ error: 'Select a valid target version.' });
  }

  try {
    const target = await releaseStore.getRelease(pool, targetVersion);
    if (!target) return res.status(404).json({ error: 'Rollback target not found' });
    if (!target.stable) {
      return res.status(400).json({ error: 'Only a release marked stable can be a rollback target.' });
    }
    if (target.version === versionConfig.version) {
      return res.status(400).json({ error: 'The selected version is already deployed.' });
    }

    const plan = releaseStore.buildRollbackPlan({
      currentVersion: versionConfig.version,
      targetRelease: target,
      reason: req.body?.reason,
    });

    await releaseStore.logAudit(pool, 'rollback_planned', {
      version: versionConfig.version,
      targetVersion: target.version,
      detail: `${plan.gitTag}: ${plan.reason || 'no reason provided'}`,
    });

    return res.status(201).json(plan);
  } catch (err) {
    console.error('POST /api/admin/rollback failed:', err.message);
    return res.status(500).json({ error: 'Could not record rollback plan' });
  }
});

app.get('/api/admin/audit', requireAdmin, async (req, res) => {
  try {
    res.json(await releaseStore.listAudit(pool));
  } catch (err) {
    console.error('GET /api/admin/audit failed:', err.message);
    res.status(500).json({ error: 'Could not load activity log' });
  }
});

// GET /api/tasks - return every task, oldest first.
app.get(taskPaths, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ${TASK_COLUMNS} FROM tasks ORDER BY id ASC`
    );
    res.json(result.rows.map(serializeTask));
  } catch (err) {
    // Log the real error for the developer, send a short message to the page.
    console.error('GET /api/tasks failed:', err.message);
    res.status(500).json({ error: 'Could not load tasks' });
  }
});

// POST /api/tasks - add one task. Body: { "title": "Buy milk" }
app.post(taskPaths, async (req, res) => {
  const title = parseTitle(req.body?.title);

  // Validate before touching the database.
  if (!title) {
    return res.status(400).json({ error: 'Title must be between 1 and 200 characters' });
  }

  try {
    // $1 is filled by the value in the array below. This prevents SQL injection.
    const result = await pool.query(
      `INSERT INTO tasks (title) VALUES ($1) RETURNING ${TASK_COLUMNS}`,
      [title]
    );
    res.status(201).json(serializeTask(result.rows[0]));
  } catch (err) {
    console.error('POST /api/tasks failed:', err.message);
    res.status(500).json({ error: 'Could not add task' });
  }
});

// PATCH /api/tasks/:id - set the completed status of one task.
app.patch(taskPathsWithId, async (req, res) => {
  const id = parseId(req.params.id);
  const completed = parseCompleted(req.body || {});

  if (!id) {
    return res.status(400).json({ error: 'Invalid task id' });
  }

  if (completed === null) {
    return res.status(400).json({ error: 'completed must be true or false' });
  }

  try {
    const result = await pool.query(
      `UPDATE tasks SET completed = $1 WHERE id = $2 RETURNING ${TASK_COLUMNS}`,
      [completed, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

    res.json(serializeTask(result.rows[0]));
  } catch (err) {
    console.error('PATCH /api/tasks/:id failed:', err.message);
    res.status(500).json({ error: 'Could not update task' });
  }
});

// DELETE /api/tasks/:id - remove one task by id.
app.delete(taskPathsWithId, async (req, res) => {
  const id = parseId(req.params.id);

  if (!id) {
    return res.status(400).json({ error: 'Invalid task id' });
  }

  try {
    const result = await pool.query('DELETE FROM tasks WHERE id = $1', [id]);

    // rowCount is 0 when no row matched, so the task does not exist.
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // 204 = success, nothing to send back.
    res.sendStatus(204);
  } catch (err) {
    console.error('DELETE /api/tasks/:id failed:', err.message);
    res.status(500).json({ error: 'Could not delete task' });
  }
});

// ---------------------------------------------------------------------
// 4. Serve the built React app
// ---------------------------------------------------------------------
// "npm run build" puts the static files in client/dist.
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));

// Any other URL returns index.html so React can show the page.
// Keep this route LAST, after all the API routes.
app.get('*', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'), (err) => {
    if (err) {
      res.status(404).send('Client build not found. Run "npm run build" first.');
    }
  });
});

// ---------------------------------------------------------------------
// 5. Prepare the database, then start the web server
// ---------------------------------------------------------------------
async function start() {
  try {
    // Create the table only if it does not exist yet. That is why a brand
    // new local database and a brand new Render database both just work.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(
      'ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT FALSE'
    );

    const legacyDoneColumn = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'done'"
    );

    if (legacyDoneColumn.rowCount > 0) {
      await pool.query(
        'UPDATE tasks SET completed = done WHERE done IS DISTINCT FROM completed'
      );
    }

    // Additive release tables plus idempotent seed data. Existing tasks and
    // administrator changes are never overwritten.
    await releaseStore.initialize(pool, versionConfig);

    console.log(
      `Connected to PostgreSQL; tasks and release data are ready (v${versionConfig.version}).`
    );

    // PORT is the port Render tells us to use. Locally it is 3000.
    return new Promise((resolve, reject) => {
      const server = app.listen(PORT, '0.0.0.0', () => {
        console.log(`Task Tracker server listening on 0.0.0.0:${PORT}`);
        resolve(server);
      });
      server.on('error', reject);
    });
  } catch (err) {
    // A wrong DATABASE_URL or disabled SSL lands here.
    console.error('Could not connect to PostgreSQL:', err.message);
    if (require.main === module) process.exit(1);
    throw err;
  }
}

if (require.main === module) {
  start();
}

module.exports = { app, start, versionConfig };
