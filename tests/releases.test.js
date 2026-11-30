const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildRollbackPlan,
  initialize,
  parseInputList,
  serializeRelease,
  summarize,
  validateReleaseInput,
} = require('../server/releases');

function createFakePool(responses = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: String(sql).replace(/\s+/g, ' ').trim(), params });
      const key = Object.keys(responses).find((fragment) => sql.includes(fragment));
      return key ? responses[key] : { rows: [], rowCount: 0 };
    },
  };
}

test('database initialization is additive and never deletes data', async () => {
  const pool = createFakePool();
  const config = {
    version: '2.1.0',
    lastStableVersion: '2.0.0',
    releases: [
      {
        version: '2.1.0',
        title: 'Current',
        releaseDate: '2026-11-30',
        status: 'Draft',
        stable: false,
        features: ['one'],
      },
    ],
  };

  await initialize(pool, config);

  assert.ok(pool.calls.length >= 6);
  for (const call of pool.calls) {
    assert.doesNotMatch(call.sql, /\bDROP\b|\bDELETE\b|\bTRUNCATE\b/i);
  }
  assert.ok(
    pool.calls.some(
      (call) => call.sql.includes('CREATE TABLE IF NOT EXISTS releases')
    )
  );
  assert.ok(
    pool.calls.every(
      (call) =>
        !call.sql.includes('INSERT INTO releases') ||
        call.sql.includes('ON CONFLICT (version) DO NOTHING')
    )
  );
});

test('release input validation accepts newline lists and rejects bad versions', () => {
  const result = validateReleaseInput({
    version: 'v2.1.1',
    title: 'Patch release',
    features: 'First fix\nSecond fix',
    bugFixes: [],
  });

  assert.equal(result.error, undefined);
  assert.equal(result.value.version, '2.1.1');
  assert.deepEqual(result.value.features, ['First fix', 'Second fix']);
  assert.equal(result.value.status, 'Draft');
  assert.equal(validateReleaseInput({ version: '2', title: 'Bad' }).error !== undefined, true);
  assert.deepEqual(parseInputList(''), []);
});

test('stored JSON lists are serialized safely', () => {
  const release = serializeRelease({
    id: 1,
    version: '2.0.0',
    title: 'Stable',
    release_date: '2026-11-29',
    description: 'notes',
    features: '["a","b"]',
    bug_fixes: '[]',
    improvements: '[]',
    status: 'Archived',
    is_stable: true,
    git_tag: 'v2.0.0',
  });

  assert.deepEqual(release.features, ['a', 'b']);
  assert.deepEqual(release.bugFixes, []);
  assert.equal(release.stable, true);
});

test('rollback planner records a plan without executing changes', () => {
  const plan = buildRollbackPlan({
    currentVersion: '2.1.0',
    targetRelease: {
      version: '2.0.0',
      title: 'Stable',
      gitTag: 'v2.0.0',
    },
    reason: 'Failed release',
  });

  assert.equal(plan.executed, false);
  assert.equal(plan.type, 'planned');
  assert.equal(plan.targetVersion, '2.0.0');
  assert.ok(plan.steps.some((step) => step.includes('v2.0.0')));
  assert.match(plan.databaseWarning, /No database operation/i);
});

test('summarize picks published release and latest stable version', () => {
  const releases = [
    {
      version: '2.1.0',
      title: 'Current',
      status: 'Draft',
      stable: false,
    },
    {
      version: '2.0.0',
      title: 'Stable',
      status: 'Published',
      stable: true,
    },
    {
      version: '1.0.0',
      title: 'Old',
      status: 'Archived',
      stable: true,
    },
  ];

  const summary = summarize(releases, { version: '2.1.0', lastStableVersion: '2.0.0' });
  assert.equal(summary.deployedVersion, '2.1.0');
  assert.equal(summary.currentRelease.version, '2.0.0');
  assert.equal(summary.lastStableVersion, '2.0.0');
});
