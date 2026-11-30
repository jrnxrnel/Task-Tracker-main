// =====================================================================
// Centralized semantic version helpers.
// version.json at the repository root is the single source of truth.
// =====================================================================

const fs = require('node:fs');

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;

function normalizeVersion(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/^v/i, '');
  return SEMVER_PATTERN.test(trimmed) ? trimmed : null;
}

function toGitTag(version) {
  const normalized = normalizeVersion(version);
  return normalized ? `v${normalized}` : null;
}

function parseSemver(version) {
  const normalized = normalizeVersion(version);
  if (!normalized) return null;
  return normalized.split('.').map((part) => Number(part));
}

// Returns -1 when a < b, 0 when equal, 1 when a > b.
function compareVersions(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return null;

  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] < right[index] ? -1 : 1;
    }
  }
  return 0;
}

function loadVersionConfig(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const version = normalizeVersion(parsed.version);

  if (!version) {
    throw new Error(`Invalid semantic version in ${filePath}: ${parsed.version}`);
  }

  const releases = Array.isArray(parsed.releases) ? parsed.releases : [];

  return {
    ...parsed,
    version,
    releases,
    lastStableVersion: normalizeVersion(parsed.lastStableVersion) || null,
  };
}

module.exports = {
  SEMVER_PATTERN,
  normalizeVersion,
  toGitTag,
  compareVersions,
  loadVersionConfig,
};
