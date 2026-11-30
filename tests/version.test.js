const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const {
  compareVersions,
  loadVersionConfig,
  normalizeVersion,
  toGitTag,
} = require('../server/version');

const config = loadVersionConfig(path.join(root, 'version.json'));

test('central version uses semantic versioning', () => {
  assert.equal(config.version, normalizeVersion(config.version));
  assert.match(config.version, /^\d+\.\d+\.\d+$/);
  assert.equal(toGitTag(config.version), `v${config.version}`);
});

test('all package manifests match the central version', () => {
  const files = [
    path.join(root, 'package.json'),
    path.join(root, 'package-lock.json'),
    path.join(root, 'client', 'package.json'),
    path.join(root, 'client', 'package-lock.json'),
  ];

  for (const file of files) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(parsed.version, config.version, `${file} version is out of sync`);
  }
});

test('previous releases are preserved in history', () => {
  const versions = config.releases.map((release) => release.version);
  assert.ok(versions.includes('2.0.0'));
  assert.ok(versions.includes('1.0.0'));
  assert.equal(new Set(versions).size, versions.length);

  const stableVersions = config.releases.filter((release) => release.stable);
  assert.ok(stableVersions.length >= 1);
  assert.ok(versions.includes(config.lastStableVersion));
});

test('semver comparison orders releases correctly', () => {
  assert.equal(compareVersions('2.1.0', '2.0.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('2.1.0', '2.1.0'), 0);
  assert.equal(normalizeVersion('v2.1.0'), '2.1.0');
  assert.equal(normalizeVersion('release-2'), null);
});
