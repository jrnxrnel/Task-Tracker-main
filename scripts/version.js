// =====================================================================
// Bump the centralized version. Example:
//   node scripts/version.js 2.1.1 "Fix release date formatting"
//
// This script only edits version files. It never commits, tags, pushes,
// or deploys; those steps stay explicit and reviewable.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const { compareVersions, normalizeVersion } = require('../server/version');

const root = path.join(__dirname, '..');
const versionFile = path.join(root, 'version.json');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function updateManifestVersion(file, version) {
  if (!fs.existsSync(file)) return false;
  const manifest = readJson(file);
  manifest.version = version;
  writeJson(file, manifest);
  return true;
}

function updateLockfileVersion(file, version) {
  if (!fs.existsSync(file)) return false;
  const lock = readJson(file);
  lock.version = version;
  if (lock.packages && lock.packages['']) {
    lock.packages[''].version = version;
  }
  writeJson(file, lock);
  return true;
}

function main() {
  const [requestedVersion, ...titleParts] = process.argv.slice(2);
  const version = normalizeVersion(requestedVersion);

  if (!version) {
    console.error('Usage: node scripts/version.js MAJOR.MINOR.PATCH "Release title"');
    process.exit(1);
  }

  const config = readJson(versionFile);
  const currentVersion = normalizeVersion(config.version);
  const comparison = compareVersions(version, currentVersion);

  if (comparison !== 1) {
    console.error(
      `New version ${version} must be greater than the current version ${currentVersion}.`
    );
    process.exit(1);
  }

  const title = titleParts.join(' ').trim() || `Release ${version}`;
  const releaseDate = new Date().toISOString().slice(0, 10);

  config.version = version;
  config.releaseDate = releaseDate;
  config.status = 'Draft';
  config.releases = Array.isArray(config.releases) ? config.releases : [];
  config.releases.unshift({
    version,
    title,
    releaseDate,
    description: `Release ${version}. Add details in RELEASE_NOTES.md and CHANGELOG.md.`,
    features: [],
    bugFixes: [],
    improvements: [],
    status: 'Draft',
    stable: false,
    gitTag: `v${version}`,
  });

  writeJson(versionFile, config);
  updateManifestVersion(path.join(root, 'package.json'), version);
  updateManifestVersion(path.join(root, 'client', 'package.json'), version);
  updateLockfileVersion(path.join(root, 'package-lock.json'), version);
  updateLockfileVersion(path.join(root, 'client', 'package-lock.json'), version);

  console.log(`Version updated to ${version} (${title}).`);
  console.log('Previous releases were preserved in version.json.');
  console.log('Next: update CHANGELOG.md and RELEASE_NOTES.md, run npm test, then commit and tag.');
}

main();
